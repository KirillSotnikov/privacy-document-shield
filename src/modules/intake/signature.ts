/**
 * File-signature ("magic byte") sniffing and header-only dimension parsing.
 * Pure functions over bytes; no decoding happens here, so oversized images can
 * be rejected before the browser allocates a full raster.
 */
import type { DocumentKind } from '../../types/contracts';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function sniffKind(bytes: Uint8Array): DocumentKind | null {
  if (bytes.length >= 8 && PNG_SIGNATURE.every((b, i) => bytes[i] === b)) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (findAscii(bytes, '%PDF-', 0, 1024) >= 0) return 'pdf';
  return null;
}

export interface Dimensions {
  width: number;
  height: number;
}

function u32be(b: Uint8Array, o: number): number {
  return ((b[o]! << 24) >>> 0) + (b[o + 1]! << 16) + (b[o + 2]! << 8) + b[o + 3]!;
}

function u16be(b: Uint8Array, o: number): number {
  return (b[o]! << 8) + b[o + 1]!;
}

/** Reads IHDR width/height. Returns null if the header is missing or malformed. */
export function readPngDimensions(bytes: Uint8Array): Dimensions | null {
  // signature(8) + length(4) + "IHDR"(4) + width(4) + height(4)
  if (bytes.length < 24) return null;
  if (u32be(bytes, 8) !== 13) return null;
  const type = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
  if (type !== 'IHDR') return null;
  return { width: u32be(bytes, 16), height: u32be(bytes, 20) };
}

/**
 * Walks JPEG marker segments to the first SOFn frame header. Returns null when
 * no frame header is found (e.g. truncated file).
 */
export function readJpegDimensions(bytes: Uint8Array): Dimensions | null {
  let i = 2; // skip SOI
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    let marker = bytes[i + 1]!;
    // Skip fill bytes (0xFF padding).
    while (marker === 0xff && i + 2 < bytes.length) {
      i++;
      marker = bytes[i + 1]!;
    }
    i += 2;
    // Standalone markers without a length field.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    if (marker === 0xd9 || marker === 0xda) return null; // EOI / start of scan before SOF
    if (i + 1 >= bytes.length) return null;
    const len = u16be(bytes, i);
    if (len < 2) return null;
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      if (i + 6 >= bytes.length) return null;
      return { height: u16be(bytes, i + 3), width: u16be(bytes, i + 5) };
    }
    i += len;
  }
  return null;
}

/** Index of an ASCII token in bytes[from, to), or -1. */
export function findAscii(bytes: Uint8Array, token: string, from = 0, to = bytes.length): number {
  const end = Math.min(to, bytes.length) - token.length;
  outer: for (let i = Math.max(0, from); i <= end; i++) {
    for (let j = 0; j < token.length; j++) {
      if (bytes[i + j] !== token.charCodeAt(j)) continue outer;
    }
    return i;
  }
  return -1;
}

/**
 * Conservative check for PDF encryption: the trailer of an encrypted PDF
 * references an /Encrypt dictionary. A match anywhere rejects the file, which
 * can reject a few unusual unencrypted PDFs (safe direction).
 */
export function pdfLooksEncrypted(bytes: Uint8Array): boolean {
  return findAscii(bytes, '/Encrypt') >= 0;
}
