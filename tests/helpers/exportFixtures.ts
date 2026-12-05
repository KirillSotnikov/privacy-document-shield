/** Test-only helpers to build exported PDFs from synthetic pixel buffers (Node zlib as the Flate codec). */
import { deflateSync, inflateSync } from 'node:zlib';
import { buildImagePdf, type EncodedPage } from '../../src/modules/exporter/pdfEncoder';
import { applyMasksRgba, rgbaToRgb } from '../../src/modules/sanitizer/sanitize';
import type { ExpectedPage } from '../../src/modules/validator/structure';
import type { PixelBox } from '../../src/types/contracts';

export const nodeInflate = async (b: Uint8Array) => new Uint8Array(inflateSync(b));

/** Synthetic page: white with a grey "text" bar in every 40 px band. */
export function syntheticRgba(w: number, h: number): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) {
    if (y % 40 < 12) for (let x = 10; x < w - 10; x++) d.fill(60, (y * w + x) * 4, (y * w + x) * 4 + 3);
  }
  return d;
}

export function exportPages(pages: { w: number; h: number; rects: PixelBox[] }[]) {
  const encoded: EncodedPage[] = [];
  const expected: ExpectedPage[] = [];
  for (const p of pages) {
    const rgb = rgbaToRgb(applyMasksRgba(syntheticRgba(p.w, p.h), p.w, p.h, p.rects), p.w, p.h);
    encoded.push({ widthPx: p.w, heightPx: p.h, widthPt: p.w / 2.5, heightPt: p.h / 2.5, rgbDeflated: new Uint8Array(deflateSync(rgb)) });
    expected.push({ widthPx: p.w, heightPx: p.h, widthPt: p.w / 2.5, heightPt: p.h / 2.5, maskRects: p.rects });
  }
  return { bytes: buildImagePdf(encoded), encoded, expected };
}
