/**
 * STUB layouts for detection unit tests: lines of text turned into word boxes
 * (fixed 18 px per character, 40 px line height). "  |  " inserts a wide gap,
 * which starts a new layout cell (form column). NOT OCR output.
 */
import type { OcrPageResult } from '../../src/types/contracts';
import { stubPage, type StubWord } from './ocrStub';

export const CHAR_W = 18;

export function textLine(y: number, text: string, x0 = 100, conf = 92): { y: number; words: StubWord[] } {
  const words: StubWord[] = [];
  let x = x0;
  for (const segment of text.split(' | ')) {
    for (const w of segment.split(/\s+/).filter(Boolean)) {
      words.push({ text: w, x0: x, width: w.length * CHAR_W, conf });
      x += w.length * CHAR_W + 12;
    }
    x += 300; // column gap
  }
  return { y, words };
}

/** One line per entry, 60 px apart (or explicit [x0, text] / [x0, y, text]). */
export function textPageOf(lines: (string | [number, string] | [number, number, string])[], opts: { pageIndex?: number; conf?: number } = {}): OcrPageResult {
  let y = 100;
  return stubPage(
    lines.map((l) => {
      const [x0, yy, text] = typeof l === 'string' ? [100, y, l] : l.length === 2 ? [l[0], y, l[1]] : l;
      y = yy + 60;
      return textLine(yy, text, x0, opts.conf);
    }),
    { pageIndex: opts.pageIndex, width: 2400, height: 3200 },
  );
}
