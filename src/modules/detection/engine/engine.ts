/**
 * Detection engine. Two stages, so a profile change never re-runs OCR or
 * even recognizers:
 *
 *   analyzePage(TextPage)  → profile-independent scored candidates (cacheable)
 *   applyProfile(cands, P) → default selection per profile (cheap)
 *
 * Pipeline per page: recognizers → context analysis (labels, negative
 * context, reclassification) → confidence scoring → geometry mapping →
 * candidate resolution.
 */
import { CATALOG, type EntityType } from '../catalog';
import { policyFor, type DetectionProfile } from '../profiles';
import type { Span, TextPage, Token } from '../text/textPage';
import { spanGeometry } from '../text/textPage';
import type { Candidate, Evidence } from '../types';
import type { NormalizedRect, PixelBox } from '../../../types/contracts';
import { clampScore, defaultSelected, levelOf, SCORE } from './confidence';
import { analyzeContext, displayLabel } from './context';
import { ev, type Feature, type RawFinding, type Recognizer } from './core';
import { RecognizerRegistry } from './registry';
import { resolveCandidates } from './resolver';

export const CANDIDATE_PADDING_PX = 2;

export interface EngineOptions {
  features?: ReadonlySet<Feature>;
}

/** Profile-independent candidate (defaultSelected is computed by applyProfile). */
export interface AnalyzedCandidate extends Candidate {
  /** Ambiguous structure without a supporting label: never pre-selected. */
  ambiguousWithoutContext: boolean;
}

function toRect(b: PixelBox, page: TextPage): NormalizedRect {
  const x0 = Math.max(0, b.x0 - CANDIDATE_PADDING_PX);
  const y0 = Math.max(0, b.y0 - CANDIDATE_PADDING_PX);
  const x1 = Math.min(page.widthPx, b.x1 + CANDIDATE_PADDING_PX);
  const y1 = Math.min(page.heightPx, b.y1 + CANDIDATE_PADDING_PX);
  return { x: x0 / page.widthPx, y: y0 / page.heightPx, w: (x1 - x0) / page.widthPx, h: (y1 - y0) / page.heightPx };
}

interface Scored {
  entity: EntityType;
  score: number;
  evidence: Evidence[];
  methods: RawFinding['methods'];
  ambiguousWithoutContext: boolean;
}

/** Context + confidence for one raw finding; null = dropped (e.g. required label missing). */
export function scoreFinding(page: TextPage, f: RawFinding, minOcr: number): Scored | null {
  let entity = f.entityType;
  let score = f.base;
  const evidence = [...f.evidence];
  const methods = new Set(f.methods);
  let hasLabel = !!f.labelDerived;

  if (!f.labelDerived) {
    const ctx = analyzeContext(page, f.spans[0]!);
    const labelEntity = ctx.label?.entry.entity;
    const positives = f.contextEntities ?? [f.entityType];
    if (ctx.label && labelEntity && f.reclassify?.includes(labelEntity)) {
      entity = labelEntity;
      hasLabel = true;
    } else if (ctx.label && labelEntity && positives.includes(labelEntity)) {
      hasLabel = true;
    } else if (ctx.label && labelEntity === null) {
      score += SCORE.negative;
      evidence.push(ev('negative-context', `Labelled “${displayLabel(ctx.label.phrase)}”, which is usually not personal`));
    } else if (ctx.label && labelEntity) {
      score += SCORE.conflict;
      evidence.push(ev('negative-context', `Nearby label “${displayLabel(ctx.label.phrase)}” suggests a different field`));
    }
    if (hasLabel && ctx.label) {
      score += SCORE.label;
      methods.add('context');
      evidence.push(ev('label', `${ctx.where === 'above' ? 'Below' : 'Next to'} the label “${displayLabel(ctx.label.phrase)}”`));
    }
    if (f.negative?.test(ctx.around) && !hasLabel) {
      score += SCORE.negative;
      evidence.push(ev('negative-context', 'Nearby words suggest a different kind of number'));
    }
    if (f.requireContext && !hasLabel) return null;
  }
  if (f.validation === 'pass') score += SCORE.validationPass;
  if (f.validation === 'fail') score += SCORE.validationFail;
  if (f.repaired) score += SCORE.repaired;
  if (minOcr < SCORE.lowOcrThreshold) {
    score += SCORE.lowOcr;
    evidence.push(ev('low-ocr', 'Some characters were hard to read'));
  }
  const ambiguousWithoutContext = !!f.ambiguous && !hasLabel;
  if (ambiguousWithoutContext) {
    score = Math.min(score, SCORE.ambiguousCap);
    evidence.push(ev('format', 'Number format is shared with other identifiers; no label nearby'));
  }
  return { entity, score: clampScore(score), evidence, methods: [...methods], ambiguousWithoutContext };
}

export class DetectionEngine {
  constructor(
    readonly registry: RecognizerRegistry,
    private readonly options: EngineOptions = {},
  ) {}

  private recognizers(): Recognizer[] {
    return this.registry.active(this.options.features);
  }

  /** Run all active recognizers on one page and return resolved, profile-independent candidates. */
  analyzePage(page: TextPage): AnalyzedCandidate[] {
    const all: AnalyzedCandidate[] = [];
    const ids = new Map<string, number>();
    for (const r of this.recognizers()) {
      let findings: RawFinding[];
      try {
        findings = r.find(page);
      } catch {
        // A faulty recognizer must not break the page; it simply contributes nothing.
        continue;
      }
      for (const f of findings.slice(0, 2000)) {
        const geo = f.spans.map((s: Span) => spanGeometry(s)).filter((g) => g !== null);
        if (!geo.length) continue;
        const tokens: Token[] = geo.flatMap((g) => g.tokens);
        const minOcr = page.source === 'native' ? 100 : Math.min(...tokens.map((t) => t.conf));
        const s = scoreFinding(page, f, minOcr);
        if (!s) continue;
        const info = CATALOG[s.entity];
        const regions = geo.map((g) => toRect(g.box, page));
        const box: PixelBox = {
          x0: Math.min(...geo.map((g) => g.box.x0)),
          y0: Math.min(...geo.map((g) => g.box.y0)),
          x1: Math.max(...geo.map((g) => g.box.x1)),
          y1: Math.max(...geo.map((g) => g.box.y1)),
        };
        const baseId = `${page.source}-p${page.pageIndex}-${s.entity}-${tokens[0]!.id}-${tokens[tokens.length - 1]!.id}`;
        const n = ids.get(baseId) ?? 0;
        ids.set(baseId, n + 1);
        const level = levelOf(s.score);
        all.push({
          id: n ? `${baseId}-${n}` : baseId,
          pageIndex: page.pageIndex,
          entityType: s.entity,
          category: info.category,
          label: f.label && s.entity === f.entityType ? f.label : info.name,
          region: toRect(box, page),
          regions,
          pixelBox: box,
          spanIds: [...new Set(tokens.map((t) => t.id))],
          text: f.spans.map((sp) => sp.cell.text.slice(sp.start, sp.end)).join(' '),
          minOcrConfidence: minOcr,
          recognizerId: r.id,
          recognizerVersion: r.version,
          methods: page.source === 'native' ? [...s.methods, 'native-text'] : [...s.methods, 'ocr'],
          confidence: level,
          score: s.score,
          geometry: geo.some((g) => g.partial) || page.source === 'native' ? 'approximate' : 'reliable',
          evidence: s.evidence,
          secret: !!info.secret,
          defaultSelected: defaultSelected(s.entity, level, { ambiguousWithoutContext: s.ambiguousWithoutContext }),
          ambiguousWithoutContext: s.ambiguousWithoutContext,
        });
      }
    }
    const byId = new Map(all.map((c) => [c.id, c]));
    return resolveCandidates(all).map((c) => ({ ...c, ambiguousWithoutContext: byId.get(c.id)?.ambiguousWithoutContext ?? false }));
  }
}

/** Compute default selection for a profile (pure; never changes what is listed). */
export function applyProfile(cands: AnalyzedCandidate[], profile: DetectionProfile): Candidate[] {
  return cands.map(({ ambiguousWithoutContext, ...c }) => ({
    ...c,
    defaultSelected: defaultSelected(c.entityType, c.confidence, { policy: policyFor(profile, c.entityType), ambiguousWithoutContext }),
  }));
}
