/**
 * Per-page detection pipeline used by the app after OCR:
 *
 *   OCR words ──► TextPage ──► engine ─┐
 *   native text ─► split (corroborated)┤─► resolve ─► AnalyzedCandidate[]
 *                    └─ hidden words ──┼─► hidden-text finding (never masked)
 *   visual codes (QR / barcodes) ──────┘
 *
 * The result is profile-independent and kept in memory for the session only
 * (so a profile change or a search never repeats OCR). It is dropped on reset.
 */
import type { OcrPageResult } from '../../types/contracts';
import { CATALOG } from './catalog';
import type { AnalyzedCandidate, DetectionEngine } from './engine/engine';
import { resolveCandidates } from './engine/resolver';
import { buildTextPage, type TextPage } from './text/textPage';
import { splitNativeText, type NativeTextItemLike } from './text/nativeText';
import type { DocumentFinding } from './types';

export interface PageAnalysis {
  pageIndex: number;
  analyzed: AnalyzedCandidate[];
  /** Searchable text (OCR + corroborated native text). Transient, in memory only. */
  textPages: TextPage[];
  findings: DocumentFinding[];
  quality: PageQuality;
}

export interface PageQuality {
  words: number;
  meanConfidence: number | null;
  /** Share of words with OCR confidence below 60. */
  lowConfidenceShare: number;
  /** True when a noticeable part of the page was hard to read. */
  degraded: boolean;
}

export function pageQuality(ocr: OcrPageResult): PageQuality {
  const words = ocr.words.length;
  const low = ocr.words.filter((w) => w.confidence < 60).length;
  const share = words ? low / words : 0;
  return { words, meanConfidence: ocr.meanConfidence, lowConfidenceShare: share, degraded: words >= 5 && (share > 0.25 || (ocr.meanConfidence ?? 100) < 65) };
}

export function analyzeOcrPage(
  engine: DetectionEngine,
  ocr: OcrPageResult,
  extra: { native?: readonly NativeTextItemLike[] | null; visual?: readonly AnalyzedCandidate[] } = {},
): PageAnalysis {
  const findings: DocumentFinding[] = [];
  const ocrPage = buildTextPage(ocr, 'ocr');
  const textPages: TextPage[] = [ocrPage];
  let all: AnalyzedCandidate[] = engine.analyzePage(ocrPage);

  if (extra.native && extra.native.length) {
    const split = splitNativeText(extra.native, ocr);
    if (split.visible.words.length) {
      const nativePage = buildTextPage(split.visible, 'native');
      textPages.push(nativePage);
      all = all.concat(engine.analyzePage(nativePage));
    }
    if (split.hidden.words.length) {
      const hiddenTypes = [...new Set(engine.analyzePage(buildTextPage(split.hidden, 'native')).map((c) => CATALOG[c.entityType].name))];
      const n = split.hidden.words.length;
      findings.push({
        id: `hidden-text-p${ocr.pageIndex}`,
        kind: 'hidden-text',
        status: 'found',
        pageIndex: ocr.pageIndex,
        label: `Hidden text on page ${ocr.pageIndex + 1}`,
        detail:
          `${n} embedded word${n > 1 ? 's are' : ' is'} not visible on the page (for example white, covered or off-page text)` +
          (hiddenTypes.length ? `, including what looks like: ${hiddenTypes.slice(0, 4).join(', ')}${hiddenTypes.length > 4 ? ', …' : ''}.` : '.') +
          ' It cannot be masked because nothing is drawn there; it is not included in the redacted export.',
        sensitive: hiddenTypes.length > 0,
      });
    }
    if (split.rotated > 0) {
      findings.push({
        id: `rotated-text-p${ocr.pageIndex}`,
        kind: 'rotated-text',
        status: 'not-inspected',
        pageIndex: ocr.pageIndex,
        label: `Rotated text on page ${ocr.pageIndex + 1}`,
        detail: 'Some embedded text is rotated or skewed; only its visible (OCR) reading was checked.',
      });
    }
  }
  if (extra.visual?.length) all = all.concat(extra.visual);

  const byId = new Map(all.map((c) => [c.id, c]));
  const analyzed = resolveCandidates(all).map((c) => ({ ...c, ambiguousWithoutContext: byId.get(c.id)?.ambiguousWithoutContext ?? false }));
  const quality = pageQuality(ocr);
  if (quality.degraded) {
    findings.push({
      id: `scan-quality-p${ocr.pageIndex}`,
      kind: 'scan-quality',
      status: 'found',
      pageIndex: ocr.pageIndex,
      label: `Page ${ocr.pageIndex + 1} was hard to read`,
      detail: 'Parts of this page were recognised with low confidence. Automatic detection may have missed information there — check it visually.',
    });
  }
  return { pageIndex: ocr.pageIndex, analyzed, textPages, findings, quality };
}
