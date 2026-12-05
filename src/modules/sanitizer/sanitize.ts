/**
 * M6 Pixel sanitizer. Overwrites approved mask regions with opaque black in a
 * COPY of the page pixels. The original raster (preview/OCR canvas) is never
 * modified. Pure functions over pixel arrays, so they are unit-testable.
 */
import type { PixelBox } from '../../types/contracts';

export const MASK_RGB = [0, 0, 0] as const;

/** Returns a new RGBA buffer with every rect filled opaque black. */
export function applyMasksRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  rects: readonly PixelBox[],
): Uint8ClampedArray {
  if (rgba.length !== width * height * 4) throw new RangeError('Pixel buffer size mismatch');
  const out = new Uint8ClampedArray(rgba); // copy
  for (const r of rects) {
    if (!(r.x0 >= 0 && r.y0 >= 0 && r.x1 <= width && r.y1 <= height && r.x1 > r.x0 && r.y1 > r.y0)) {
      throw new RangeError('Mask rect outside the page');
    }
    for (let y = r.y0; y < r.y1; y++) {
      let i = (y * width + r.x0) * 4;
      for (let x = r.x0; x < r.x1; x++, i += 4) {
        out[i] = MASK_RGB[0];
        out[i + 1] = MASK_RGB[1];
        out[i + 2] = MASK_RGB[2];
        out[i + 3] = 255;
      }
    }
  }
  return out;
}

/** RGBA → packed RGB, compositing any transparency onto white. */
export function rgbaToRgb(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  if (rgba.length !== width * height * 4) throw new RangeError('Pixel buffer size mismatch');
  const out = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    const a = rgba[i + 3]!;
    if (a === 255) {
      out[j] = rgba[i]!;
      out[j + 1] = rgba[i + 1]!;
      out[j + 2] = rgba[i + 2]!;
    } else {
      const k = a / 255;
      out[j] = Math.round(rgba[i]! * k + 255 * (1 - k));
      out[j + 1] = Math.round(rgba[i + 1]! * k + 255 * (1 - k));
      out[j + 2] = Math.round(rgba[i + 2]! * k + 255 * (1 - k));
    }
  }
  return out;
}
