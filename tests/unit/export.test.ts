/**
 * Sanitizer (M6), fresh PDF encoder (M7) and byte-level validator (M8).
 * Synthetic pixel buffers only; compression via Node zlib.
 */
import { describe, expect, it } from 'vitest';
import { deflateSync } from 'node:zlib';
import { applyMasksRgba, rgbaToRgb } from '../../src/modules/sanitizer/sanitize';
import { buildImagePdf, fmtNumber } from '../../src/modules/exporter/pdfEncoder';
import { bytesToLatin1, validateStructureAndPixels } from '../../src/modules/validator/structure';
import { normalizedToPixelRect } from '../../src/modules/renderer/geometry';
import { makePdf, readFixture } from '../helpers/fixtures';
import { exportPages, nodeInflate, syntheticRgba } from '../helpers/exportFixtures';

describe('normalizedToPixelRect (outward rounding)', () => {
  it('rounds start down and end up, clamped to the page', () => {
    expect(normalizedToPixelRect({ x: 0.1001, y: 0.2, w: 0.2, h: 0.0999 }, 1000, 1000)).toEqual({ x0: 100, y0: 200, x1: 301, y1: 300 });
    expect(normalizedToPixelRect({ x: 0, y: 0, w: 1, h: 1 }, 7, 3)).toEqual({ x0: 0, y0: 0, x1: 7, y1: 3 });
  });
  it('always covers the exact normalised area', () => {
    const r = { x: 0.343137, y: 0.352809, w: 0.301789, h: 0.036432 };
    const p = normalizedToPixelRect(r, 1530, 1980);
    expect(p.x0).toBeLessThanOrEqual(r.x * 1530);
    expect(p.x1).toBeGreaterThanOrEqual((r.x + r.w) * 1530);
    expect(p.y0).toBeLessThanOrEqual(r.y * 1980);
    expect(p.y1).toBeGreaterThanOrEqual((r.y + r.h) * 1980);
  });
  it('rejects invalid rects', () => {
    expect(() => normalizedToPixelRect({ x: 0.9, y: 0, w: 0.2, h: 0.1 }, 10, 10)).toThrow(RangeError);
    expect(() => normalizedToPixelRect({ x: NaN, y: 0, w: 0.2, h: 0.1 }, 10, 10)).toThrow(RangeError);
  });
});

describe('sanitizer', () => {
  it('fills mask rects opaque black, leaves other pixels and the input untouched', () => {
    const src = syntheticRgba(20, 20);
    const before = new Uint8ClampedArray(src);
    const out = applyMasksRgba(src, 20, 20, [{ x0: 2, y0: 3, x1: 6, y1: 5 }]);
    expect(src).toEqual(before); // copy, not in-place
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 20; x++) {
        const i = (y * 20 + x) * 4;
        const inside = x >= 2 && x < 6 && y >= 3 && y < 5;
        const px = [...out.subarray(i, i + 4)];
        if (inside) expect(px).toEqual([0, 0, 0, 255]);
        else expect(px).toEqual([...before.subarray(i, i + 4)]);
      }
    }
  });
  it('rejects rects outside the page and size mismatches', () => {
    expect(() => applyMasksRgba(syntheticRgba(4, 4), 4, 4, [{ x0: 0, y0: 0, x1: 5, y1: 1 }])).toThrow(RangeError);
    expect(() => applyMasksRgba(new Uint8ClampedArray(3), 4, 4, [])).toThrow(RangeError);
  });
  it('converts RGBA to RGB and composites transparency on white', () => {
    const rgb = rgbaToRgb(new Uint8ClampedArray([10, 20, 30, 255, 0, 0, 0, 0, 0, 0, 0, 128]), 3, 1);
    expect([...rgb]).toEqual([10, 20, 30, 255, 255, 255, 127, 127, 127]);
  });
});

describe('fresh PDF encoder', () => {
  const { bytes } = exportPages([{ w: 60, h: 80, rects: [{ x0: 5, y0: 5, x1: 20, y1: 12 }] }, { w: 50, h: 40, rects: [] }]);
  const text = bytesToLatin1(bytes);
  it('writes an image-only PDF with no source objects or metadata', () => {
    expect(text.startsWith('%PDF-1.7\n')).toBe(true);
    expect(text.endsWith('%%EOF\n')).toBe(true);
    expect((text.match(/\/Subtype \/Image/g) ?? []).length).toBe(2);
    for (const forbidden of ['/Font', '/Info', '/Metadata', '/Annots', '/JavaScript', '/JS', '/OpenAction', '/AcroForm', '/EmbeddedFile', '/URI', '(']) {
      const outsideStreams = text.replace(/stream\n[\s\S]*?\nendstream/g, '');
      expect(outsideStreams, forbidden).not.toContain(forbidden);
    }
  });
  it('is deterministic', () => {
    const again = exportPages([{ w: 60, h: 80, rects: [{ x0: 5, y0: 5, x1: 20, y1: 12 }] }, { w: 50, h: 40, rects: [] }]).bytes;
    expect(again).toEqual(bytes);
  });
  it('rejects empty and invalid input', () => {
    expect(() => buildImagePdf([])).toThrow(RangeError);
    expect(() => fmtNumber(NaN)).toThrow(RangeError);
    expect(fmtNumber(612)).toBe('612');
    expect(fmtNumber(612.123456)).toBe('612.1235');
  });
});

describe('byte-level validator', () => {
  const pages = [{ w: 60, h: 80, rects: [{ x0: 5, y0: 5, x1: 20, y1: 12 }] }, { w: 50, h: 40, rects: [{ x0: 0, y0: 30, x1: 50, y1: 40 }] }];
  const passed = (checks: { passed: boolean }[]) => checks.map((c) => c.passed);

  it('passes our own encoder output', async () => {
    const { bytes, expected } = exportPages(pages);
    const checks = await validateStructureAndPixels(bytes, expected, nodeInflate);
    expect(passed(checks)).toEqual([true, true]);
    expect(checks[1]!.detail).toBe('2 region(s), 605 pixels checked, 0 not black'); // 15×7 + 50×10
  });

  it('FAILS the unsafe overlay control and an ordinary source PDF (structure)', async () => {
    const expected = [{ widthPx: 1530, heightPx: 1980, widthPt: 612, heightPt: 792, maskRects: [{ x0: 0, y0: 0, x1: 10, y1: 10 }] }];
    for (const bytes of [readFixture('unsafe_overlay_control.pdf'), readFixture('demo_two_pages.pdf'), makePdf(1)]) {
      const checks = await validateStructureAndPixels(new Uint8Array(bytes), expected, nodeInflate);
      expect(passed(checks)).toEqual([false, false]);
    }
  });

  it('FAILS when a masked pixel is not black (mask not burned in)', async () => {
    const { encoded, expected } = exportPages(pages);
    // Tamper: re-encode page 1 from unmasked pixels while expecting the mask.
    encoded[0] = { ...encoded[0]!, rgbDeflated: new Uint8Array(deflateSync(rgbaToRgb(syntheticRgba(60, 80), 60, 80))) };
    const checks = await validateStructureAndPixels(buildImagePdf(encoded), expected, nodeInflate);
    expect(passed(checks)).toEqual([true, false]);
    expect(checks[1]!.detail).toMatch(/[1-9]\d* not black/);
  });

  it('FAILS on added metadata, text operators, trailing data and wrong page count', async () => {
    const { bytes, expected } = exportPages(pages);
    const t = bytesToLatin1(bytes);
    const enc = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
    const variants = [
      t.replace('<< /Size 9 /Root 1 0 R >>', '<< /Size 9 /Root 1 0 R /Info 1 0 R >>'),
      t.replace('/Type /Catalog /Pages 2 0 R', '/Type /Catalog /Pages 2 0 R /OpenAction 3 0 R'),
      t.replace('/Im0 Do\nQ\n', '/Im0 Do\nQ\n'.replace('Q', 'Q')).replace('q\n24 0 0 32 0 0 cm', 'q\n24 0 0 32 0 0 cm\nBT (x) Tj ET'),
      `${t}% appended\n`,
      t.replace('%%EOF\n', '%%EOF\n1 0 obj\n<< >>\nendobj\n'),
    ];
    for (const v of variants) {
      expect(v).not.toBe(t);
      expect(passed(await validateStructureAndPixels(enc(v), expected, nodeInflate))[0]).toBe(false);
    }
    expect(passed(await validateStructureAndPixels(bytes, expected.slice(0, 1), nodeInflate))[0]).toBe(false);
  });

  it('FAILS when no mask regions are given (nothing to verify)', async () => {
    const { bytes, expected } = exportPages([{ w: 30, h: 30, rects: [] }]);
    expect(passed(await validateStructureAndPixels(bytes, expected, nodeInflate))).toEqual([true, false]);
  });
});
