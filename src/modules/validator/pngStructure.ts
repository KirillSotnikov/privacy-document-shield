/**
 * M8 Output validator for PNG exports (byte level). Works only from the
 * output bytes plus the expectations (image size and approved mask rects).
 *
 *  1. Structure (allowlist): PNG signature, then exactly IHDR, one or more
 *     consecutive IDAT, IEND; every CRC valid; IHDR = expected size, 8-bit
 *     RGB, no interlace; nothing after IEND. Any ancillary chunk (text,
 *     EXIF, ICC, time, physical size …) or private chunk fails the check.
 *  2. Pixels: the image data is decompressed from the bytes, every scanline
 *     must use filter 0, and every pixel inside every approved mask rect must
 *     be exactly black.
 */
import type { PixelBox } from '../../types/contracts';
import { crc32, PNG_SIGNATURE } from '../exporter/pngEncoder';
import type { Inflate, ValidationCheck } from './structure';

export interface ExpectedImage {
  widthPx: number;
  heightPx: number;
  maskRects: PixelBox[];
}

class PngStructureError extends Error {}

const u32 = (b: Uint8Array, o: number) => ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;

/** Split a PNG into chunks; throws on any framing, CRC or trailing-data problem. */
export function readPngChunks(bytes: Uint8Array): { type: string; data: Uint8Array }[] {
  if (bytes.length < PNG_SIGNATURE.length || PNG_SIGNATURE.some((v, i) => bytes[i] !== v)) throw new PngStructureError('not a PNG signature');
  const chunks: { type: string; data: Uint8Array }[] = [];
  let o = PNG_SIGNATURE.length;
  while (o < bytes.length) {
    if (o + 12 > bytes.length) throw new PngStructureError('truncated chunk');
    const len = u32(bytes, o);
    if (len > bytes.length - o - 12) throw new PngStructureError('chunk length out of range');
    const typeBytes = bytes.subarray(o + 4, o + 8);
    const type = String.fromCharCode(...typeBytes);
    if (!/^[A-Za-z]{4}$/.test(type)) throw new PngStructureError('invalid chunk type');
    const data = bytes.subarray(o + 8, o + 8 + len);
    if (crc32([typeBytes, data]) !== u32(bytes, o + 8 + len)) throw new PngStructureError(`bad CRC in ${type}`);
    chunks.push({ type, data });
    o += 12 + len;
    if (type === 'IEND') break;
  }
  if (o !== bytes.length) throw new PngStructureError('data after IEND');
  return chunks;
}

export async function validatePngStructureAndPixels(bytes: Uint8Array, expected: ExpectedImage, inflate: Inflate): Promise<ValidationCheck[]> {
  const structure: ValidationCheck = {
    id: 'structure',
    label: 'Fresh file structure: only image header, pixel data and end marker (no text, EXIF, colour profile or other metadata chunks)',
    passed: false,
    detail: '',
  };
  const pixels: ValidationCheck = {
    id: 'mask-pixels',
    label: 'Every approved mask region is solid black in the exported image data',
    passed: false,
    detail: 'not checked: structure rejected',
  };

  let idat: Uint8Array;
  try {
    const chunks = readPngChunks(bytes);
    const types = chunks.map((c) => c.type);
    const n = types.length;
    if (n < 3 || types[0] !== 'IHDR' || types[n - 1] !== 'IEND' || types.slice(1, n - 1).some((t) => t !== 'IDAT')) {
      throw new PngStructureError(`unexpected chunk sequence (${[...new Set(types)].join(', ')})`);
    }
    const ih = chunks[0]!.data;
    if (ih.length !== 13) throw new PngStructureError('IHDR length');
    const w = u32(ih, 0);
    const h = u32(ih, 4);
    if (w !== expected.widthPx || h !== expected.heightPx) throw new PngStructureError('image size');
    if (ih[8] !== 8 || ih[9] !== 2 || ih[10] !== 0 || ih[11] !== 0 || ih[12] !== 0) throw new PngStructureError('pixel format');
    if (chunks[n - 1]!.data.length !== 0) throw new PngStructureError('IEND length');
    const parts = chunks.slice(1, n - 1).map((c) => c.data);
    idat = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) {
      idat.set(p, o);
      o += p.length;
    }
    structure.passed = true;
    structure.detail = `${w}×${h} RGB image, ${n} chunks (IHDR, ${n - 2} IDAT, IEND), no ancillary chunks`;
  } catch (err) {
    structure.detail = err instanceof PngStructureError ? `rejected: ${err.message}` : 'rejected: unreadable file';
    return [structure, pixels];
  }

  try {
    const raw = await inflate(idat);
    const { widthPx: w, heightPx: h } = expected;
    const stride = w * 3 + 1;
    if (raw.length !== h * stride) throw new PngStructureError('image data size mismatch');
    for (let y = 0; y < h; y++) if (raw[y * stride] !== 0) throw new PngStructureError('unexpected scanline filter');
    let checked = 0;
    let bad = 0;
    for (const r of expected.maskRects) {
      for (let y = r.y0; y < r.y1; y++) {
        for (let x = r.x0; x < r.x1; x++) {
          const i = y * stride + 1 + x * 3;
          checked++;
          if (raw[i] !== 0 || raw[i + 1] !== 0 || raw[i + 2] !== 0) bad++;
        }
      }
    }
    const rects = expected.maskRects.length;
    pixels.passed = bad === 0 && rects > 0;
    pixels.detail = rects === 0 ? 'no mask regions to check' : `${rects} region(s), ${checked} pixels checked, ${bad} not black`;
  } catch (err) {
    pixels.detail = err instanceof PngStructureError ? `rejected: ${err.message}` : 'rejected: image data could not be decompressed';
  }
  return [structure, pixels];
}
