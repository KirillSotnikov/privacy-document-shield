/**
 * M4 PII detector (baseline). Consumes OCR output only — never file names,
 * fixture ground truth or anything outside the recognised words.
 *
 * 1. For each OCR line, rebuild the line text by joining its words with one
 *    space, recording each word's [start, end) character range.
 * 2. Normalise cautiously with 1:1 character substitutions only (dash variants
 *    → "-"), so character offsets still map back to words.
 * 3. Run the recognizers on the line text.
 * 4. Map each match's character range to every word it overlaps and union those
 *    words' pixel boxes (same page, same line) → candidate region.
 * 5. Resolve overlapping matches on a line (longest wins).
 */
import type { BaselineCandidate as Candidate, OcrPageResult, OcrWord } from '../../types/contracts';
import { pixelBoxToNormalized, unionBoxes } from '../renderer/geometry';
import { BASELINE_RECOGNIZERS, type Recognizer, type TextMatch } from './recognizers';

export interface WordRange {
  wordId: string;
  start: number;
  end: number;
}

export interface LineText {
  text: string;
  ranges: WordRange[];
}

/** Dash/hyphen look-alikes OCR commonly emits; each maps to one ASCII char. */
const ONE_TO_ONE: Record<string, string> = {
  '‐': '-', '‑': '-', '‒': '-', '–': '-', '—': '-', '−': '-',
};

export function normalizeForMatching(text: string): string {
  return Array.from(text, (ch) => (ch.length === 1 ? (ONE_TO_ONE[ch] ?? ch) : ch)).join('');
}

export function buildLineText(words: readonly OcrWord[]): LineText {
  let text = '';
  const ranges: WordRange[] = [];
  for (const w of words) {
    if (text.length > 0) text += ' ';
    const start = text.length;
    text += w.text;
    ranges.push({ wordId: w.id, start, end: text.length });
  }
  return { text, ranges };
}

function resolveOverlaps(matches: TextMatch[]): TextMatch[] {
  const sorted = [...matches].sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const kept: TextMatch[] = [];
  for (const m of sorted) {
    if (!kept.some((k) => m.start < k.end && k.start < m.end)) kept.push(m);
  }
  return kept.sort((a, b) => a.start - b.start);
}

/** Padding (px) added around candidate boxes before normalisation. */
export const CANDIDATE_PADDING_PX = 2;

export function detectCandidates(
  page: OcrPageResult,
  recognizers: readonly Recognizer[] = BASELINE_RECOGNIZERS,
): Candidate[] {
  const byId = new Map(page.words.map((w) => [w.id, w]));
  const candidates: Candidate[] = [];
  for (const line of page.lines) {
    const words = line.wordIds.map((id) => byId.get(id)).filter((w): w is OcrWord => !!w);
    if (words.length === 0) continue;
    const { text, ranges } = buildLineText(words);
    const normalized = normalizeForMatching(text);
    const matches = resolveOverlaps(recognizers.flatMap((r) => r.find(normalized)));
    for (const m of matches) {
      const covered = ranges.filter((r) => r.start < m.end && m.start < r.end);
      if (covered.length === 0) continue;
      const coveredWords = covered.map((r) => byId.get(r.wordId)!);
      const pixelBox = unionBoxes(coveredWords.map((w) => w.bbox));
      candidates.push({
        id: `${line.id}-c${m.start}`,
        category: m.category,
        pageIndex: page.pageIndex,
        region: pixelBoxToNormalized(pixelBox, page.widthPx, page.heightPx, CANDIDATE_PADDING_PX),
        pixelBox,
        spanIds: coveredWords.map((w) => w.id),
        text: text.slice(m.start, m.end),
        minOcrConfidence: Math.min(...coveredWords.map((w) => w.confidence)),
        rule: m.rule,
      });
    }
  }
  return candidates;
}
