/**
 * M7 Fresh PNG encoder (single page). Writes a brand-new PNG from sanitized
 * pixels only: signature, IHDR (8-bit truecolour RGB, no interlace), one IDAT
 * and IEND. No ancillary chunks are ever written — no tEXt/iTXt/zTXt, eXIf,
 * tIME, iCCP, gAMA or pHYs — so nothing from the source file (EXIF, PDF
 * metadata, text layers) can be carried over.
 */

export const PNG_SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
/** Largest side accepted by the encoder (matches the intake pixel limits with margin). */
export const PNG_MAX_SIDE = 20_000;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(parts: readonly Uint8Array[]): number {
  let c = 0xffffffff;
  for (const p of parts) for (let i = 0; i < p.length; i++) c = CRC_TABLE[(c ^ p[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

function u32(n: number): Uint8Array {
  return Uint8Array.of((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
}

function chunk(type: string, data: Uint8Array): Uint8Array[] {
  const t = ascii(type);
  return [u32(data.length), t, data, u32(crc32([t, data]))];
}

/**
 * PNG scanlines for packed RGB pixels: each row is prefixed with filter type 0
 * (None). Lossless; the validator relies on every filter byte being 0.
 */
export function rgbToScanlines(rgb: Uint8Array, width: number, height: number): Uint8Array {
  if (rgb.length !== width * height * 3) throw new RangeError('Pixel buffer size mismatch');
  const stride = width * 3;
  const out = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) out.set(rgb.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  return out;
}

/**
 * Build the PNG from already zlib-compressed scanlines (see rgbToScanlines).
 * `deflate` is injected by the caller (browser CompressionStream or Node zlib).
 */
export function buildPng(width: number, height: number, zlibScanlines: Uint8Array): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > PNG_MAX_SIDE || height > PNG_MAX_SIDE) {
    throw new RangeError('Invalid image size');
  }
  // IHDR: width, height, bit depth 8, colour type 2 (RGB), compression 0, filter 0, interlace 0.
  const ihdr = new Uint8Array(13);
  ihdr.set(u32(width), 0);
  ihdr.set(u32(height), 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const parts = [PNG_SIGNATURE, ...chunk('IHDR', ihdr), ...chunk('IDAT', zlibScanlines), ...chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
