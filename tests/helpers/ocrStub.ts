/**
 * STUB OCR layouts for unit tests. These are hand-written word boxes, NOT OCR
 * output, and are never counted as OCR evidence.
 */
import type { OcrLine, OcrPageResult, OcrWord } from '../../src/types/contracts';

export interface StubWord {
  text: string;
  x0: number;
  width: number;
  conf?: number;
}

/** Build a page where each entry of `lines` is one OCR line at the given y. */
export function stubPage(
  lines: { y: number; h?: number; words: StubWord[] }[],
  opts: { pageIndex?: number; width?: number; height?: number } = {},
): OcrPageResult {
  const pageIndex = opts.pageIndex ?? 0;
  const words: OcrWord[] = [];
  const outLines: OcrLine[] = [];
  lines.forEach((ln, li) => {
    const lineId = `p${pageIndex}-l${li}`;
    const h = ln.h ?? 40;
    const ids: string[] = [];
    ln.words.forEach((w, wi) => {
      const id = `${lineId}-w${wi}`;
      ids.push(id);
      words.push({
        id,
        pageIndex,
        lineId,
        text: w.text,
        bbox: { x0: w.x0, y0: ln.y, x1: w.x0 + w.width, y1: ln.y + h },
        confidence: w.conf ?? 90,
      });
    });
    const first = ln.words[0]!;
    const last = ln.words[ln.words.length - 1]!;
    outLines.push({ id: lineId, pageIndex, wordIds: ids, bbox: { x0: first.x0, y0: ln.y, x1: last.x0 + last.width, y1: ln.y + h } });
  });
  return {
    pageIndex,
    widthPx: opts.width ?? 1530,
    heightPx: opts.height ?? 1980,
    words,
    lines: outLines,
    meanConfidence: 90,
    durationMs: 0,
  };
}
