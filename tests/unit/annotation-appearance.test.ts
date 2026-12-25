/**
 * Visible annotation / form-field appearance areas (release 0.2.0-rc.2):
 * pixel-difference attribution, coverage by redactions and the export gate.
 * Synthetic RGBA buffers only; the real PDF.js renders are exercised in
 * tests/integration/annotation-appearance.test.ts and tests/e2e/annotations.spec.ts.
 */
import { describe, expect, it } from 'vitest';
import {
  acknowledgementKey,
  appearanceGate,
  appearanceLabel,
  findAppearanceRegions,
  MIN_CHANGED_PIXELS,
  uncoveredRegions,
  type AnnotationBox,
  type AppearanceScan,
} from '../../src/modules/inspection/annotationAppearance';

const W = 100;
const H = 80;
const white = () => new Uint8ClampedArray(W * H * 4).fill(255);
function paint(buf: Uint8ClampedArray, x0: number, y0: number, x1: number, y1: number, v = 0) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) buf.set([v, v, v, 255], (y * W + x) * 4);
  return buf;
}
const box = (x0: number, y0: number, x1: number, y1: number, kind: AnnotationBox['kind'] = 'annotation', subtype = 'FreeText'): AnnotationBox => ({
  kind,
  subtype,
  box: { x0, y0, x1, y1 },
});

describe('findAppearanceRegions', () => {
  it('reports an annotation whose appearance changes pixels, as its whole on-page rectangle (+2 px)', () => {
    const base = white();
    const withA = paint(white(), 20, 10, 40, 20);
    const { regions, notVisible } = findAppearanceRegions(0, withA, base, W, H, [box(15, 8, 60, 25)]);
    expect(notVisible).toBe(0);
    expect(regions).toHaveLength(1);
    expect(regions[0]).toMatchObject({ pageIndex: 0, kind: 'annotation', subtype: 'FreeText', changedPixels: 200 });
    expect(regions[0]!.region.x).toBeCloseTo(13 / W);
    expect(regions[0]!.region.y).toBeCloseTo(6 / H);
    expect(regions[0]!.region.w).toBeCloseTo(49 / W);
    expect(regions[0]!.region.h).toBeCloseTo(21 / H);
  });

  it('does not report annotations that draw nothing (hidden, empty or off-page)', () => {
    const base = paint(white(), 0, 0, 10, 10); // page content identical in both renders
    const withA = paint(white(), 0, 0, 10, 10);
    const { regions, notVisible } = findAppearanceRegions(0, withA, base, W, H, [box(20, 20, 40, 40), box(-500, -500, -400, -400), box(NaN, 0, 5, 5)]);
    expect(regions).toEqual([]);
    expect(notVisible).toBe(3);
  });

  it('ignores anti-aliasing noise below the threshold and fewer than MIN_CHANGED_PIXELS pixels', () => {
    const withA = paint(white(), 20, 20, 60, 60, 245); // Δ = 30 per pixel, below the threshold
    paint(withA, 70, 70, 71, 70 + MIN_CHANGED_PIXELS - 1); // 3 strong pixels
    const { regions } = findAppearanceRegions(0, withA, white(), W, H, [box(10, 10, 99, 79)]);
    expect(regions).toEqual([]);
  });

  it('reports changed pixels outside every annotation rectangle as an unattributed area', () => {
    const withA = paint(white(), 80, 60, 90, 70);
    const { regions } = findAppearanceRegions(2, withA, white(), W, H, [box(0, 0, 10, 10)]);
    expect(regions).toHaveLength(1);
    expect(regions[0]).toMatchObject({ id: 'appearance-p2-other', kind: 'unattributed', changedPixels: 100 });
    expect(regions[0]!.region.x).toBeCloseTo(78 / W);
    expect(regions[0]!.region.w).toBeCloseTo(14 / W);
  });

  it('clips areas to the page and keeps form fields distinct from annotations', () => {
    const withA = paint(white(), 90, 0, 100, 5);
    const { regions } = findAppearanceRegions(0, withA, white(), W, H, [{ ...box(85, -20, 130, 6, 'form-field', 'Widget'), fieldType: 'Tx' }]);
    expect(regions[0]).toMatchObject({ kind: 'form-field', subtype: 'Widget', fieldType: 'Tx' });
    const r = regions[0]!.region;
    expect(r.y).toBe(0);
    expect(r.x + r.w).toBeLessThanOrEqual(1);
    expect(appearanceLabel(regions[0]!)).toBe('Form field (text field)');
  });

  it('rejects buffers that do not match the page size (no silent partial analysis)', () => {
    expect(() => findAppearanceRegions(0, new Uint8ClampedArray(16), white(), W, H, [])).toThrow();
  });
});

const region = (id: string, x: number, y: number, w: number, h: number, pageIndex = 0) => ({
  id,
  pageIndex,
  kind: 'annotation' as const,
  subtype: 'FreeText',
  region: { x, y, w, h },
  changedPixels: 50,
});
const done = (...regions: ReturnType<typeof region>[]): AppearanceScan => ({ status: 'done', annotations: regions.length, notVisible: 0, regions });

describe('coverage and export gate', () => {
  const a = region('a', 0.1, 0.1, 0.2, 0.05);
  const b = region('b', 0.5, 0.5, 0.2, 0.05, 1);

  it('an area counts as covered only when one selected redaction on the same page contains it', () => {
    const scan = done(a, b);
    expect(uncoveredRegions(scan, [{ pageIndex: 0, region: { x: 0.09, y: 0.09, w: 0.25, h: 0.08 } }]).map((r) => r.id)).toEqual(['b']);
    expect(uncoveredRegions(scan, [{ pageIndex: 0, region: { x: 0.5, y: 0.5, w: 0.2, h: 0.05 } }]).map((r) => r.id)).toEqual(['a', 'b']); // wrong page
    // Two halves together still count as uncovered (conservative).
    expect(uncoveredRegions(scan, [
      { pageIndex: 0, region: { x: 0.1, y: 0.1, w: 0.1, h: 0.05 } },
      { pageIndex: 0, region: { x: 0.2, y: 0.1, w: 0.1, h: 0.05 } },
    ]).map((r) => r.id)).toEqual(['a', 'b']);
  });

  it('blocks export while the check is pending and when it failed (fail closed)', () => {
    expect(appearanceGate({ status: 'pending', checked: 0, total: 2 }, [], null)).toMatchObject({ available: false, needsAcknowledgement: false });
    const failed = appearanceGate({ status: 'failed', pages: [1] }, [], 'anything');
    expect(failed.available).toBe(false);
    expect(failed.reason).toMatch(/page 2 could not be checked/);
  });

  it('requires a confirmation for exactly the current uncovered set', () => {
    const scan = done(a, b);
    const both = uncoveredRegions(scan, []);
    expect(appearanceGate(scan, both, null)).toMatchObject({ available: false, needsAcknowledgement: true });
    expect(appearanceGate(scan, both, acknowledgementKey(both)).available).toBe(true);
    const onlyB = uncoveredRegions(scan, [{ pageIndex: 0, region: a.region }]);
    // A confirmation of a different set is not valid.
    expect(appearanceGate(scan, onlyB, acknowledgementKey(both)).available).toBe(false);
    expect(appearanceGate(scan, onlyB, acknowledgementKey(onlyB)).available).toBe(true);
  });

  it('needs nothing when every area is covered, or for images', () => {
    expect(appearanceGate(done(a), [], null)).toEqual({ available: true, reason: '', needsAcknowledgement: false });
    expect(appearanceGate({ status: 'not-applicable' }, [], null).available).toBe(true);
  });
});
