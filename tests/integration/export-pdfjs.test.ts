/**
 * Independent re-open of exported PDFs with PDF.js (legacy build for Node).
 * Our encoder output must pass; the unsafe overlay control must FAIL because
 * its "hidden" text is still extractable and it carries document metadata.
 */
import { describe, expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { inspectWithPdfJs, type PdfDocLike } from '../../src/modules/validator/pdfjsInspect';
import { readFixture } from '../helpers/fixtures';
import { exportPages } from '../helpers/exportFixtures';

async function open(bytes: Uint8Array) {
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0, useSystemFonts: false });
  return { doc: (await task.promise) as unknown as PdfDocLike, task };
}

describe('PDF.js re-open check', () => {
  it('passes a fresh image-only export', async () => {
    const { bytes, expected } = exportPages([
      { w: 300, h: 400, rects: [{ x0: 10, y0: 10, x1: 100, y1: 30 }] },
      { w: 200, h: 100, rects: [] },
    ]);
    const { doc, task } = await open(bytes);
    const check = await inspectWithPdfJs(doc, expected);
    await task.destroy();
    expect(check.passed, check.detail).toBe(true);
    expect(check.detail).toBe('2 page(s), 0 text items, 0 annotations');
  });

  it('FAILS the unsafe overlay control (extractable hidden text + metadata)', async () => {
    const { doc, task } = await open(new Uint8Array(readFixture('unsafe_overlay_control.pdf')));
    const check = await inspectWithPdfJs(doc, [{ widthPx: 1530, heightPx: 1980, widthPt: 612, heightPt: 792, maskRects: [] }]);
    await task.destroy();
    expect(check.passed).toBe(false);
    expect(check.detail).toMatch(/extractable text item/);
    expect(check.detail).toMatch(/document info fields/);
    expect(check.detail).not.toContain('hidden@example.net'); // counts only, never content
  });

  it('FAILS an ordinary text PDF (the demo source document)', async () => {
    const { doc, task } = await open(new Uint8Array(readFixture('demo_two_pages.pdf')));
    const exp = { widthPx: 1530, heightPx: 1980, widthPt: 612, heightPt: 792, maskRects: [] };
    const check = await inspectWithPdfJs(doc, [exp, exp]);
    await task.destroy();
    expect(check.passed).toBe(false);
  });
});
