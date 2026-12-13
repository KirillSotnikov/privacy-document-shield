/** Pure helpers behind the editor: resize/draw geometry, download names, labels. */
import { describe, expect, it } from 'vitest';
import { MIN_RECT_SIZE, normalizedToPixelRect, rectFromPoints, resizeRect } from '../../src/modules/renderer/geometry';
import { redactedFileName } from '../../src/modules/exporter/filename';
import { pageList } from '../../src/components/labels';

describe('resizeRect', () => {
  const r = { x: 0.2, y: 0.2, w: 0.4, h: 0.2 };
  it('moves only the dragged corner', () => {
    expect(resizeRect(r, 'se', 0.1, 0.05)).toEqual({ x: 0.2, y: 0.2, w: expect.closeTo(0.5), h: expect.closeTo(0.25) });
    const nw = resizeRect(r, 'nw', -0.1, -0.1);
    expect(nw.x).toBeCloseTo(0.1);
    expect(nw.y).toBeCloseTo(0.1);
    expect(nw.x + nw.w).toBeCloseTo(0.6); // opposite corner fixed
    expect(nw.y + nw.h).toBeCloseTo(0.4);
    const ne = resizeRect(r, 'ne', 0.05, 0.05);
    expect([ne.x, ne.y + ne.h]).toEqual([0.2, expect.closeTo(0.4)]);
    const sw = resizeRect(r, 'sw', 0.05, 0.05);
    expect([sw.x + sw.w, sw.y]).toEqual([expect.closeTo(0.6), 0.2]);
  });
  it('never flips, shrinks below the minimum or leaves the page', () => {
    const tiny = resizeRect(r, 'se', -5, -5);
    expect(tiny.w).toBeCloseTo(MIN_RECT_SIZE);
    expect(tiny.h).toBeCloseTo(MIN_RECT_SIZE);
    const big = resizeRect(r, 'se', 5, 5);
    expect(big.x + big.w).toBeLessThanOrEqual(1);
    expect(big.y + big.h).toBeLessThanOrEqual(1);
    const left = resizeRect(r, 'nw', -5, -5);
    expect([left.x, left.y]).toEqual([0, 0]);
    expect(() => resizeRect(r, 'se', NaN, 0)).toThrow();
  });
});

describe('rectFromPoints (drawing)', () => {
  it('normalises drag direction and clamps to the page', () => {
    expect(rectFromPoints(0.6, 0.5, 0.2, 0.3)).toEqual({ x: 0.2, y: 0.3, w: expect.closeTo(0.4), h: expect.closeTo(0.2) });
    expect(rectFromPoints(-0.5, -1, 1.5, 0.5)).toEqual({ x: 0, y: 0, w: 1, h: 0.5 });
  });
  it('a rect drawn at any zoom maps to the same export pixels', () => {
    // The same page-fraction rect drawn on a 612 px wide display or a 2448 px wide display.
    const atZoom = (cssW: number, cssH: number) =>
      rectFromPoints((0.25 * cssW) / cssW, (0.5 * cssH) / cssH, (0.5 * cssW) / cssW, (0.55 * cssH) / cssH);
    const a = normalizedToPixelRect(atZoom(612, 792), 1530, 1980);
    const b = normalizedToPixelRect(atZoom(2448, 3168), 1530, 1980);
    expect(a).toEqual(b);
  });
});

describe('redactedFileName', () => {
  it('appends -redacted and always writes .pdf', () => {
    expect(redactedFileName('demo_contact.png')).toBe('demo_contact-redacted.pdf');
    expect(redactedFileName('Scan 2026.03.PDF')).toBe('Scan 2026.03-redacted.pdf');
    expect(redactedFileName('two_pages.pdf')).toBe('two_pages-redacted.pdf');
  });
  it('removes path separators and control characters', () => {
    expect(redactedFileName('C:\\Users\\x\\secret.pdf')).toBe('secret-redacted.pdf');
    expect(redactedFileName('../../etc/passwd')).toBe('passwd-redacted.pdf');
    expect(redactedFileName('a\u0000b<>:"|?*.jpg')).toBe('a-b-redacted.pdf');
    expect(redactedFileName('.pdf')).toBe('document-redacted.pdf');
    expect(redactedFileName('')).toBe('document-redacted.pdf');
  });
  it('never equals the source name', () => {
    for (const n of ['x.pdf', 'x-redacted.pdf', 'x']) expect(redactedFileName(n)).not.toBe(n);
  });
});

describe('pageList', () => {
  it('compacts one-based page ranges', () => {
    expect(pageList([0, 1, 2, 4, 6, 7])).toBe('1–3, 5, 7–8');
    expect(pageList([3])).toBe('4');
    expect(pageList([])).toBe('');
  });
});
