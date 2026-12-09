/**
 * Candidate resolution: overlapping findings for the same occurrence (from
 * different recognizers or from OCR and native text) collapse into one
 * candidate. Findings on different pages are never merged.
 */
import { CATALOG } from '../catalog';
import type { Candidate } from '../types';
import type { NormalizedRect } from '../../../types/contracts';
import { levelOf } from './confidence';

const area = (r: NormalizedRect) => Math.max(0, r.w) * Math.max(0, r.h);
function inter(a: NormalizedRect, b: NormalizedRect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Same occurrence: IoU ≥ 0.3, or the smaller box lies ≥ 70 % inside the larger one. */
export function sameOccurrence(a: Candidate, b: Candidate): boolean {
  if (a.pageIndex !== b.pageIndex) return false;
  const i = inter(a.region, b.region);
  if (i === 0) return false;
  const u = area(a.region) + area(b.region) - i;
  return i / u >= 0.3 || i / Math.min(area(a.region), area(b.region)) >= 0.7;
}

/** Generic types lose ties against specific ones (DATE vs DATE_OF_BIRTH, UUID vs a labelled id). */
const GENERIC = new Set(['DATE', 'UUID', 'STREET_ADDRESS', 'PERSON_NAME', 'IPV4_ADDRESS', 'CUSTOM_TEXT']);

/**
 * A recognised token format refines a label-derived credential type for the same
 * value ("SESSION_TOKEN=eyJ…" is a JWT). The refining type wins and keeps the
 * higher of the two scores, since the label supports the same value.
 */
const REFINES: Partial<Record<string, ReadonlySet<string>>> = {
  JWT_TOKEN: new Set(['ACCESS_TOKEN', 'REFRESH_TOKEN', 'SESSION_ID', 'AUTH_COOKIE', 'API_KEY', 'PASSWORD']),
};
const refines = (a: Candidate, b: Candidate) => !!REFINES[a.entityType]?.has(b.entityType);

function better(a: Candidate, b: Candidate): Candidate {
  if (refines(a, b)) return a;
  if (refines(b, a)) return b;
  if (Math.abs(a.score - b.score) > 1e-9) return a.score > b.score ? a : b;
  const ga = GENERIC.has(a.entityType), gb = GENERIC.has(b.entityType);
  if (ga !== gb) return ga ? b : a;
  return area(a.region) >= area(b.region) ? a : b;
}

const unionRect = (a: NormalizedRect, b: NormalizedRect): NormalizedRect => {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

function merge(win: Candidate, lose: Candidate): Candidate {
  const methods = [...new Set([...win.methods, ...lose.methods])];
  const evidence = [...win.evidence];
  const seen = new Set(evidence.map((e) => e.label));
  if (win.entityType !== lose.entityType) {
    const label = `Also matches: ${lose.label}`;
    if (!seen.has(label)) evidence.push({ kind: 'multi-source', label });
  } else if (win.recognizerId !== lose.recognizerId) {
    const label = 'Found by more than one method';
    if (!seen.has(label)) evidence.push({ kind: 'multi-source', label });
  }
  if (!evidence.some((e) => e.kind === 'label')) {
    const l = lose.evidence.find((e) => e.kind === 'label');
    if (l) evidence.push(l);
  }
  // A suggestion must cover every source region of the occurrence.
  const region = unionRect(win.region, lose.region);
  const regions = win.regions.length >= lose.regions.length ? win.regions : lose.regions;
  const lifted = refines(win, lose) && lose.score > win.score ? { score: lose.score, confidence: levelOf(lose.score) } : {};
  return {
    ...win,
    ...lifted,
    text: regions === lose.regions && lose.regions.length > win.regions.length ? lose.text : win.text,
    region,
    regions: regions.length === 1 ? [region] : regions,
    pixelBox: {
      x0: Math.min(win.pixelBox.x0, lose.pixelBox.x0),
      y0: Math.min(win.pixelBox.y0, lose.pixelBox.y0),
      x1: Math.max(win.pixelBox.x1, lose.pixelBox.x1),
      y1: Math.max(win.pixelBox.y1, lose.pixelBox.y1),
    },
    spanIds: [...new Set([...win.spanIds, ...lose.spanIds])],
    minOcrConfidence: Math.min(win.minOcrConfidence, lose.minOcrConfidence),
    methods,
    evidence,
    secret: win.secret || lose.secret,
    defaultSelected: win.defaultSelected || (lose.defaultSelected && CATALOG[win.entityType].policy !== 'suggest' && win.confidence !== 'low'),
    geometry: win.geometry === 'approximate' || lose.geometry === 'approximate' ? 'approximate' : 'reliable',
  };
}

/** Deterministic: input order does not affect the result (sorted by page, position, id). */
export function resolveCandidates(input: Candidate[]): Candidate[] {
  const sorted = [...input].sort(
    (a, b) => a.pageIndex - b.pageIndex || b.score - a.score || a.region.y - b.region.y || a.region.x - b.region.x || a.id.localeCompare(b.id),
  );
  const out: Candidate[] = [];
  for (const c of sorted) {
    const idx = out.findIndex((o) => sameOccurrence(o, c));
    if (idx < 0) out.push(c);
    else {
      const o = out[idx]!;
      const w = better(o, c);
      out[idx] = merge(w, w === o ? c : o);
    }
  }
  return out.sort((a, b) => a.pageIndex - b.pageIndex || a.region.y - b.region.y || a.region.x - b.region.x || a.id.localeCompare(b.id));
}
