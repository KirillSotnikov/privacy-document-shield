/**
 * PNG output (M7 pngEncoder) and its byte-level validator (M8 pngStructure).
 * Synthetic pixel buffers only; Node zlib as the codec. The browser re-decode
 * check (decodeCheck.ts) is exercised end to end in tests/e2e/export.spec.ts.
 */
import { describe, expect, it } from 'vitest';
import { crc32 as zlibCrc32, deflateSync } from 'node:zlib';
import { applyMasksRgba, rgbaToRgb } from '../../src/modules/sanitizer/sanitize';
import { buildPng, crc32, PNG_SIGNATURE, rgbToScanlines } from '../../src/modules/exporter/pngEncoder';
import { readPngChunks, validatePngStructureAndPixels } from '../../src/modules/validator/pngStructure';
import { redactedFileName } from '../../src/modules/exporter/filename';
import type { PixelBox } from '../../src/types/contracts';
import { nodeInflate, syntheticRgba } from '../helpers/exportFixtures';

const W = 40;
const H = 30;
const RECTS: PixelBox[] = [
  { x0: 2, y0: 3, x1: 12, y1: 9 },
  { x0: 30, y0: 20, x1: 40, y1: 30 }, // touches the right/bottom edge
];

function png(rects: PixelBox[] = RECTS, burned: PixelBox[] = rects) {
  const rgb = rgbaToRgb(applyMasksRgba(syntheticRgba(W, H), W, H, burned), W, H);
  return buildPng(W, H, new Uint8Array(deflateSync(rgbToScanlines(rgb, W, H))));
}
const expected = (rects: PixelBox[] = RECTS) => ({ widthPx: W, heightPx: H, maskRects: rects });
const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
function u32(n: number) {
  return Uint8Array.of((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
}
function chunkBytes(type: string, data: Uint8Array) {
  const t = ascii(type);
  return Uint8Array.from([...u32(data.length), ...t, ...data, ...u32(crc32([t, data]))]);
}
/** Insert a chunk right after IHDR (offset 8 + 25). */
function withChunkAfterIhdr(bytes: Uint8Array, c: Uint8Array) {
  return Uint8Array.from([...bytes.subarray(0, 33), ...c, ...bytes.subarray(33)]);
}

describe('PNG encoder', () => {
  it('computes the standard CRC-32', () => {
    for (const s of ['', 'IEND', 'The quick brown fox']) expect(crc32([ascii(s)])).toBe(zlibCrc32(ascii(s)));
  });
  it('writes only signature, IHDR, IDAT and IEND', () => {
    const bytes = png();
    expect([...bytes.subarray(0, 8)]).toEqual([...PNG_SIGNATURE]);
    expect(readPngChunks(bytes).map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
    const ihdr = readPngChunks(bytes)[0]!.data;
    expect([...ihdr]).toEqual([0, 0, 0, W, 0, 0, 0, H, 8, 2, 0, 0, 0]);
  });
  it('prefixes every scanline with filter 0 and keeps pixels lossless', () => {
    const rgb = Uint8Array.from({ length: 2 * 2 * 3 }, (_, i) => i * 10);
    expect([...rgbToScanlines(rgb, 2, 2)]).toEqual([0, 0, 10, 20, 30, 40, 50, 0, 60, 70, 80, 90, 100, 110]);
    expect(() => rgbToScanlines(rgb, 3, 2)).toThrow(RangeError);
  });
  it('rejects invalid sizes', () => {
    expect(() => buildPng(0, 1, new Uint8Array())).toThrow(RangeError);
    expect(() => buildPng(1.5, 1, new Uint8Array())).toThrow(RangeError);
    expect(() => buildPng(20_001, 1, new Uint8Array())).toThrow(RangeError);
  });
  it('names the download <stem>-redacted.png', () => {
    expect(redactedFileName('demo_contact.png', 'png')).toBe('demo_contact-redacted.png');
    expect(redactedFileName('scan.pdf', 'png')).toBe('scan-redacted.png');
    expect(redactedFileName('scan.pdf')).toBe('scan-redacted.pdf');
  });
});

describe('PNG validator', () => {
  it('passes a correctly masked export and counts every mask pixel', async () => {
    const [structure, pixels] = await validatePngStructureAndPixels(png(), expected(), nodeInflate);
    expect(structure!.passed).toBe(true);
    expect(pixels!.passed).toBe(true);
    expect(pixels!.detail).toBe('2 region(s), 160 pixels checked, 0 not black');
  });
  it('fails the pixel check when a mask was not burned in (sanitizer fault)', async () => {
    const [structure, pixels] = await validatePngStructureAndPixels(png(RECTS, RECTS.slice(1)), expected(), nodeInflate);
    expect(structure!.passed).toBe(true);
    expect(pixels!.passed).toBe(false);
    expect(pixels!.detail).toMatch(/60 pixels checked|160 pixels checked/);
    expect(pixels!.detail).not.toMatch(/ 0 not black/);
  });
  it('fails when no mask regions are expected', async () => {
    const [, pixels] = await validatePngStructureAndPixels(png([]), expected([]), nodeInflate);
    expect(pixels!.passed).toBe(false);
  });
  it.each([
    ['tEXt', ascii('Comment\0SECRET-VALUE-123')],
    ['eXIf', ascii('MM\0*\0\0\0\b')],
    ['iCCP', ascii('icc\0\0x')],
    ['tIME', Uint8Array.of(7, 234, 12, 18, 0, 0, 0)],
    ['prVt', ascii('private')],
  ])('rejects an ancillary or private %s chunk', async (type, data) => {
    const [structure, pixels] = await validatePngStructureAndPixels(withChunkAfterIhdr(png(), chunkBytes(type, data)), expected(), nodeInflate);
    expect(structure!.passed).toBe(false);
    expect(structure!.detail).toContain('unexpected chunk sequence');
    expect(pixels!.passed).toBe(false);
  });
  it('rejects trailing data, a bad CRC, a wrong size and a bad signature', async () => {
    const good = png();
    const trailing = Uint8Array.from([...good, ...ascii('%%EOF hidden')]);
    const badCrc = Uint8Array.from(good);
    badCrc[29] = badCrc[29]! ^ 0xff; // IHDR CRC
    const cases: [Uint8Array, ReturnType<typeof expected>, string][] = [
      [trailing, expected(), 'data after IEND'],
      [badCrc, expected(), 'bad CRC'],
      [good, { ...expected(), widthPx: W + 1 }, 'image size'],
      [Uint8Array.from([0, ...good.subarray(1)]), expected(), 'signature'],
    ];
    for (const [bytes, exp, msg] of cases) {
      const [structure] = await validatePngStructureAndPixels(bytes, exp, nodeInflate);
      expect(structure!.passed).toBe(false);
      expect(structure!.detail).toContain(msg);
    }
  });
  it('rejects a non-zero scanline filter', async () => {
    const rgb = rgbaToRgb(applyMasksRgba(syntheticRgba(W, H), W, H, RECTS), W, H);
    const lines = rgbToScanlines(rgb, W, H);
    lines[(W * 3 + 1) * 5] = 1; // row 5 uses the Sub filter
    const bytes = buildPng(W, H, new Uint8Array(deflateSync(lines)));
    const [structure, pixels] = await validatePngStructureAndPixels(bytes, expected(), nodeInflate);
    expect(structure!.passed).toBe(true);
    expect(pixels!.passed).toBe(false);
    expect(pixels!.detail).toContain('scanline filter');
  });
  it('never reports pixel values or document text in check details', async () => {
    const checks = await validatePngStructureAndPixels(png(), expected(), nodeInflate);
    for (const c of checks) expect(c.detail).toMatch(/^[\w ×(),.:-]+$/);
  });
});
