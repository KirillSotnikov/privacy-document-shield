/**
 * M8 Output validator (browser) for PNG exports: decode the finished bytes
 * with the browser's own image decoder — a separate implementation from the
 * byte-level check in pngStructure.ts — and confirm the decoded size and that
 * every approved mask region displays as black.
 */
import type { ValidationCheck } from './structure';
import type { ExpectedImage } from './pngStructure';
import { createPageCanvas, releaseCanvas } from '../renderer/image';

/** Max channel value accepted as black after decoding (allows for colour management). */
const BLACK_MAX = 24;

export async function decodeCheck(bytes: Uint8Array, expected: ExpectedImage): Promise<ValidationCheck> {
  const check: ValidationCheck = {
    id: 'decoded-pixels',
    label: "Re-decoded with the browser's image decoder: size matches and masked regions display as black",
    passed: false,
    detail: '',
  };
  let bitmap: ImageBitmap | null = null;
  const canvas = createPageCanvas();
  try {
    bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/png' }));
    if (bitmap.width !== expected.widthPx || bitmap.height !== expected.heightPx) {
      check.detail = 'decoded image size differs from the document page';
      return check;
    }
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    let checked = 0;
    let bad = 0;
    for (const r of expected.maskRects) {
      if (r.x1 <= r.x0 || r.y1 <= r.y0) continue;
      const d = ctx.getImageData(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0).data;
      for (let k = 0; k < d.length; k += 4) {
        checked++;
        if (d[k]! > BLACK_MAX || d[k + 1]! > BLACK_MAX || d[k + 2]! > BLACK_MAX) bad++;
      }
    }
    const rects = expected.maskRects.length;
    check.passed = bad === 0 && rects > 0 && checked > 0;
    check.detail = `${rects} region(s), ${checked} decoded pixels checked, ${bad} not black`;
  } catch {
    check.detail = 'the exported image could not be decoded';
  } finally {
    bitmap?.close();
    releaseCanvas(canvas);
  }
  return check;
}
