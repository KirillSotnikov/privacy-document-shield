import { describe, expect, it } from 'vitest';
import {
  clampNormalizedRect,
  constrainedPdfScale,
  fitContain,
  isValidNormalizedRect,
  normalizedToCssPercent,
  pixelBoxToNormalized,
  unionBoxes,
} from '../../src/modules/renderer/geometry';

describe('pixelBoxToNormalized', () => {
  it('maps source pixels to normalised top-left x/y/w/h', () => {
    const r = pixelBoxToNormalized({ x0: 153, y0: 198, x1: 459, y1: 396 }, 1530, 1980);
    expect(r.x).toBeCloseTo(0.1, 10);
    expect(r.y).toBeCloseTo(0.1, 10);
    expect(r.w).toBeCloseTo(0.2, 10);
    expect(r.h).toBeCloseTo(0.1, 10);
  });
  it('pads conservatively and clamps to the page', () => {
    const r = pixelBoxToNormalized({ x0: 1, y0: 1, x1: 99, y1: 99 }, 100, 100, 5);
    expect(r).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
  it('clamps boxes that partially exceed the page', () => {
    const r = pixelBoxToNormalized({ x0: 90, y0: -10, x1: 130, y1: 20 }, 100, 100);
    expect(r).toEqual({ x: 0.9, y: 0, w: 0.1, h: 0.2 });
    expect(isValidNormalizedRect(r)).toBe(true);
  });
  it('rejects NaN, inverted, zero-size and off-page boxes and invalid pages', () => {
    expect(() => pixelBoxToNormalized({ x0: NaN, y0: 0, x1: 1, y1: 1 }, 10, 10)).toThrow(RangeError);
    expect(() => pixelBoxToNormalized({ x0: 5, y0: 0, x1: 4, y1: 1 }, 10, 10)).toThrow(RangeError);
    expect(() => pixelBoxToNormalized({ x0: 1, y0: 1, x1: 1, y1: 2 }, 10, 10)).toThrow(RangeError);
    expect(() => pixelBoxToNormalized({ x0: 20, y0: 20, x1: 30, y1: 30 }, 10, 10)).toThrow(RangeError);
    expect(() => pixelBoxToNormalized({ x0: 0, y0: 0, x1: 1, y1: 1 }, 0, 10)).toThrow(RangeError);
    expect(() => pixelBoxToNormalized({ x0: 0, y0: 0, x1: 1, y1: 1 }, Infinity, 10)).toThrow(RangeError);
  });
});

describe('unionBoxes', () => {
  it('unions multi-token word boxes on one line', () => {
    expect(
      unionBoxes([
        { x0: 525, y0: 850, x1: 640, y1: 890 },
        { x0: 655, y0: 848, x1: 880, y1: 892 },
      ]),
    ).toEqual({ x0: 525, y0: 848, x1: 880, y1: 892 });
  });
  it('throws on empty or invalid input', () => {
    expect(() => unionBoxes([])).toThrow(RangeError);
    expect(() => unionBoxes([{ x0: 0, y0: 0, x1: NaN, y1: 1 }])).toThrow(RangeError);
  });
});

describe('normalised rect helpers', () => {
  it('validates bounds', () => {
    expect(isValidNormalizedRect({ x: 0, y: 0, w: 1, h: 1 })).toBe(true);
    expect(isValidNormalizedRect({ x: 0.5, y: 0, w: 0.6, h: 0.1 })).toBe(false);
    expect(isValidNormalizedRect({ x: -0.1, y: 0, w: 0.1, h: 0.1 })).toBe(false);
    expect(isValidNormalizedRect({ x: 0, y: 0, w: 0, h: 0.1 })).toBe(false);
    expect(isValidNormalizedRect({ x: NaN, y: 0, w: 0.1, h: 0.1 })).toBe(false);
  });
  it('clamps edited rects inside the page with a minimum size', () => {
    expect(clampNormalizedRect({ x: 0.9, y: 0.95, w: 0.3, h: 0.1 })).toEqual({ x: 0.7, y: 0.9, w: 0.3, h: 0.1 });
    const tiny = clampNormalizedRect({ x: 0.2, y: 0.2, w: -1, h: 0 });
    expect(tiny.w).toBeGreaterThan(0);
    expect(tiny.h).toBeGreaterThan(0);
    expect(() => clampNormalizedRect({ x: NaN, y: 0, w: 0.1, h: 0.1 })).toThrow(RangeError);
  });
  it('converts to CSS percentages and refuses invalid rects', () => {
    expect(normalizedToCssPercent({ x: 0.25, y: 0.5, w: 0.125, h: 0.0625 })).toEqual({
      left: '25.0000%',
      top: '50.0000%',
      width: '12.5000%',
      height: '6.2500%',
    });
    expect(() => normalizedToCssPercent({ x: 0.9, y: 0, w: 0.2, h: 0.1 })).toThrow(RangeError);
  });
});

describe('fitContain (display sizing / letterboxing)', () => {
  it('fits a portrait page into a wide area (pillarbox)', () => {
    expect(fitContain(1000, 990, 1530, 1980)).toEqual({ width: 765, height: 990 });
  });
  it('fits a portrait page into a narrow area (letterbox)', () => {
    const r = fitContain(306, 2000, 1530, 1980);
    expect(r.width).toBeCloseTo(306);
    expect(r.height).toBeCloseTo(396);
  });
  it('returns zero size for an unmeasured container', () => {
    expect(fitContain(0, 500, 10, 10)).toEqual({ width: 0, height: 0 });
  });
});

describe('constrainedPdfScale', () => {
  it('uses the preferred scale for US Letter (612 x 792 pt -> 1530 x 1980 px at 2.5)', () => {
    expect(constrainedPdfScale(612, 792, 2.5, 12_000_000, 10_000)).toBe(2.5);
  });
  it('reduces the scale for oversized pages so the raster stays within 12 MP', () => {
    const s = constrainedPdfScale(2448, 3168, 2.5, 12_000_000, 10_000); // 34" x 44"
    expect(Math.floor(2448 * s) * Math.floor(3168 * s)).toBeLessThanOrEqual(12_000_000);
    expect(s).toBeLessThan(2.5);
  });
  it('respects the per-side dimension limit for extreme aspect ratios', () => {
    const s = constrainedPdfScale(14400, 100, 2.5, 12_000_000, 10_000);
    expect(14400 * s).toBeLessThanOrEqual(10_000);
  });
});
