import { describe, expect, it } from 'vitest';
import { toOcrPageResult, type TesseractPageLike } from '../../src/modules/ocr/spans';

// STUB of the tesseract.js `blocks` structure (shape only, not OCR output).
const stub: TesseractPageLike = {
  blocks: [
    {
      paragraphs: [
        {
          lines: [
            {
              bbox: { x0: 10, y0: 10, x1: 300, y1: 40 },
              words: [
                { text: 'Email:', confidence: 95, bbox: { x0: 10, y0: 10, x1: 80, y1: 40 } },
                { text: ' alex@example.com ', confidence: 85, bbox: { x0: 90, y0: 10, x1: 300, y1: 40 } },
                { text: '   ', confidence: 10, bbox: { x0: 300, y0: 10, x1: 310, y1: 40 } },
              ],
            },
            {
              bbox: { x0: 10, y0: 50, x1: 1000, y1: 80 },
              words: [
                { text: 'Off', confidence: 50, bbox: { x0: 950, y0: 50, x1: 1000, y1: 80 } }, // partially outside width 960
                { text: 'Degenerate', confidence: 50, bbox: { x0: 20, y0: 50, x1: 20, y1: 80 } },
              ],
            },
          ],
        },
      ],
    },
  ],
};

describe('toOcrPageResult', () => {
  const r = toOcrPageResult(stub, 2, 960, 1000, 1234);
  it('flattens words with ids, line ids and page index', () => {
    expect(r.words.map((w) => w.text)).toEqual(['Email:', 'alex@example.com', 'Off']);
    expect(r.words.map((w) => w.id)).toEqual(['p2-l0-w0', 'p2-l0-w1', 'p2-l1-w0']);
    expect(r.words.every((w) => w.pageIndex === 2)).toBe(true);
    expect(r.lines.map((l) => l.wordIds.length)).toEqual([2, 1]);
  });
  it('clamps boxes to the page and drops empty/degenerate words', () => {
    expect(r.words[2]!.bbox).toEqual({ x0: 950, y0: 50, x1: 960, y1: 80 });
  });
  it('computes mean confidence and carries dimensions/duration', () => {
    expect(r.meanConfidence).toBeCloseTo((95 + 85 + 50) / 3);
    expect([r.widthPx, r.heightPx, r.durationMs]).toEqual([960, 1000, 1234]);
  });
  it('handles a null block list', () => {
    const e = toOcrPageResult({ blocks: null }, 0, 10, 10, 0);
    expect(e.words).toEqual([]);
    expect(e.meanConfidence).toBeNull();
  });
});
