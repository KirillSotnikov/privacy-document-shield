/**
 * Native (embedded) PDF text for detection.
 *
 * Embedded text can disagree with what is visible: white-on-white text, text
 * under an image, clipped or off-page text, or an OCR layer that does not
 * match the picture. A mask placed over invisible text would mislead the user
 * (it covers nothing visible) and the text itself never reaches the export,
 * which is rebuilt from page images. So native words are split into:
 *
 *  - visible: an OCR word overlaps the native word and reads similarly
 *    (OCR corroboration) → used for detection with exact characters;
 *  - hidden: no corroborating OCR word → never masked; reported as a
 *    hidden-content finding (with the kinds of sensitive data it contains).
 *
 * Geometry comes from font metrics and is marked approximate.
 */
import type { OcrLine, OcrPageResult, OcrWord, PixelBox } from '../../../types/contracts';
import { normalizeToken } from './normalize';

export interface NativeTextItemLike {
  str: string;
  bbox: PixelBox;
  upright: boolean;
}

export interface NativeSplit {
  visible: OcrPageResult;
  hidden: OcrPageResult;
  /** Items skipped because they are rotated/skewed. */
  rotated: number;
  totalWords: number;
}

const alnum = (s: string) => normalizeToken(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** Sørensen–Dice similarity on character bigrams (1 = identical). */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return a && b && (a.includes(b) || b.includes(a)) ? 0.6 : 0;
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  for (const [g, n] of A) inter += Math.min(n, B.get(g) ?? 0);
  return (2 * inter) / (a.length - 1 + b.length - 1);
}

function emptyResult(pageIndex: number, widthPx: number, heightPx: number): OcrPageResult {
  return { pageIndex, widthPx, heightPx, words: [], lines: [], meanConfidence: null, durationMs: 0 };
}

/** Split each native item into words with proportional (per-character) boxes. */
export function nativeWords(items: readonly NativeTextItemLike[], pageIndex: number): { lines: { words: OcrWord[] }[]; rotated: number } {
  const lines: { words: OcrWord[] }[] = [];
  let rotated = 0;
  items.forEach((it, li) => {
    if (!it.upright) {
      rotated++;
      return;
    }
    const len = it.str.length;
    const w = it.bbox.x1 - it.bbox.x0;
    if (len === 0 || w <= 0) return;
    const words: OcrWord[] = [];
    const re = /\S+/g;
    let m: RegExpExecArray | null;
    let k = 0;
    while ((m = re.exec(it.str)) && k < 500) {
      const x0 = it.bbox.x0 + (m.index / len) * w;
      const x1 = it.bbox.x0 + ((m.index + m[0].length) / len) * w;
      words.push({
        id: `n${pageIndex}-l${li}-w${k++}`,
        pageIndex,
        lineId: `n${pageIndex}-l${li}`,
        text: m[0],
        bbox: { x0: Math.floor(x0), y0: Math.floor(it.bbox.y0), x1: Math.ceil(x1), y1: Math.ceil(it.bbox.y1) },
        confidence: 100,
      });
    }
    if (words.length) lines.push({ words });
  });
  return { lines, rotated };
}

function toResult(pageIndex: number, widthPx: number, heightPx: number, lines: OcrWord[][]): OcrPageResult {
  const r = emptyResult(pageIndex, widthPx, heightPx);
  for (const ws of lines) {
    if (!ws.length) continue;
    const id = ws[0]!.lineId;
    const line: OcrLine = {
      id,
      pageIndex,
      wordIds: ws.map((w) => w.id),
      bbox: {
        x0: Math.min(...ws.map((w) => w.bbox.x0)),
        y0: Math.min(...ws.map((w) => w.bbox.y0)),
        x1: Math.max(...ws.map((w) => w.bbox.x1)),
        y1: Math.max(...ws.map((w) => w.bbox.y1)),
      },
    };
    r.lines.push(line);
    r.words.push(...ws);
  }
  r.meanConfidence = r.words.length ? 100 : null;
  return r;
}

/** Classify native words as visible (OCR-corroborated) or hidden. */
export function splitNativeText(items: readonly NativeTextItemLike[], ocr: OcrPageResult): NativeSplit {
  const { pageIndex, widthPx, heightPx } = ocr;
  const { lines, rotated } = nativeWords(items, pageIndex);
  // Spatial buckets of OCR words by vertical centre.
  const B = 32;
  const buckets = new Map<number, OcrWord[]>();
  for (const w of ocr.words) {
    const k = Math.floor((w.bbox.y0 + w.bbox.y1) / 2 / B);
    (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(w);
  }
  const visibleLines: OcrWord[][] = [];
  const hiddenLines: OcrWord[][] = [];
  let total = 0;
  for (const { words } of lines) {
    const vis: OcrWord[] = [];
    const hid: OcrWord[] = [];
    for (const nw of words) {
      total++;
      if (nw.bbox.x1 <= 0 || nw.bbox.y1 <= 0 || nw.bbox.x0 >= widthPx || nw.bbox.y0 >= heightPx) {
        hid.push(nw); // off-page
        continue;
      }
      const h = nw.bbox.y1 - nw.bbox.y0;
      const k0 = Math.floor((nw.bbox.y0 - h * 0.3) / B);
      const k1 = Math.floor((nw.bbox.y1 + h * 0.3) / B);
      const near: OcrWord[] = [];
      for (let k = k0; k <= k1; k++) {
        for (const ow of buckets.get(k) ?? []) {
          const cx = (ow.bbox.x0 + ow.bbox.x1) / 2;
          const cy = (ow.bbox.y0 + ow.bbox.y1) / 2;
          const overlapX = Math.min(ow.bbox.x1, nw.bbox.x1) - Math.max(ow.bbox.x0, nw.bbox.x0);
          if (cy >= nw.bbox.y0 - h * 0.3 && cy <= nw.bbox.y1 + h * 0.3 && (overlapX > 0.3 * Math.min(ow.bbox.x1 - ow.bbox.x0, nw.bbox.x1 - nw.bbox.x0) || (cx >= nw.bbox.x0 && cx <= nw.bbox.x1)))
            near.push(ow);
        }
      }
      const target = alnum(nw.text);
      const ocrText = alnum(near.sort((a, b) => a.bbox.x0 - b.bbox.x0).map((w) => w.text).join(''));
      const ok = near.length > 0 && (target === '' || similarity(target, ocrText) >= 0.5 || (ocrText.length >= 3 && ocrText.includes(target)) || near.some((w) => similarity(target, alnum(w.text)) >= 0.5));
      (ok ? vis : hid).push(nw);
    }
    if (vis.length) visibleLines.push(vis);
    if (hid.length) hiddenLines.push(hid);
  }
  return {
    visible: toResult(pageIndex, widthPx, heightPx, visibleLines),
    hidden: toResult(pageIndex, widthPx, heightPx, hiddenLines),
    rotated,
    totalWords: total,
  };
}
