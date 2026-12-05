/**
 * Converts Tesseract's nested result (blocks → paragraphs → lines → words) into
 * flat, typed OCR words and lines in the page's pixel space.
 *
 * Only the fields used are described structurally, so unit tests can feed
 * hand-made stubs (clearly labelled as stubs, not OCR evidence).
 */
import type { OcrLine, OcrPageResult, OcrWord, PixelBox } from '../../types/contracts';
import { isValidPixelBox } from '../renderer/geometry';

export interface TesseractBBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface TesseractWordLike {
  text: string;
  confidence: number;
  bbox: TesseractBBox;
}
export interface TesseractLineLike {
  bbox: TesseractBBox;
  words: TesseractWordLike[];
}
export interface TesseractParagraphLike {
  lines: TesseractLineLike[];
}
export interface TesseractBlockLike {
  paragraphs: TesseractParagraphLike[];
}
export interface TesseractPageLike {
  blocks: TesseractBlockLike[] | null;
}

function clampBox(b: TesseractBBox, w: number, h: number): PixelBox | null {
  const box = {
    x0: Math.max(0, Math.min(w, b.x0)),
    y0: Math.max(0, Math.min(h, b.y0)),
    x1: Math.max(0, Math.min(w, b.x1)),
    y1: Math.max(0, Math.min(h, b.y1)),
  };
  return isValidPixelBox(box) ? box : null;
}

export function toOcrPageResult(
  data: TesseractPageLike,
  pageIndex: number,
  widthPx: number,
  heightPx: number,
  durationMs: number,
): OcrPageResult {
  const words: OcrWord[] = [];
  const lines: OcrLine[] = [];
  let lineNo = 0;
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        const lineId = `p${pageIndex}-l${lineNo++}`;
        const wordIds: string[] = [];
        for (const w of line.words) {
          const text = w.text.trim();
          const bbox = clampBox(w.bbox, widthPx, heightPx);
          // Drop empty or degenerate words; they cannot be located on the page.
          if (!text || !bbox) continue;
          const id = `${lineId}-w${wordIds.length}`;
          wordIds.push(id);
          words.push({
            id,
            pageIndex,
            lineId,
            text,
            bbox,
            confidence: Number.isFinite(w.confidence) ? w.confidence : 0,
          });
        }
        const lineBox = clampBox(line.bbox, widthPx, heightPx);
        if (wordIds.length > 0 && lineBox) lines.push({ id: lineId, pageIndex, bbox: lineBox, wordIds });
      }
    }
  }
  const meanConfidence =
    words.length > 0 ? words.reduce((s, w) => s + w.confidence, 0) / words.length : null;
  return { pageIndex, widthPx, heightPx, words, lines, meanConfidence, durationMs };
}
