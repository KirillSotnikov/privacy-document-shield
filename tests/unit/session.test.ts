import { describe, expect, it } from 'vitest';
import { createGenerationGuard } from '../../src/modules/session/generation';
import { checkAggregateBudget } from '../../src/modules/session/documentLoader';
import { DEFAULT_LIMITS } from '../../src/modules/intake/limits';
import type { RenderedPage } from '../../src/types/contracts';

describe('generation guard (stale-result protection)', () => {
  it('invalidates earlier generations', async () => {
    const g = createGenerationGuard();
    const first = g.next();
    const results: string[] = [];
    const late = (async () => {
      await new Promise((r) => setTimeout(r, 10));
      if (g.isCurrent(first)) results.push('stale result applied');
    })();
    g.next(); // e.g. reset / cancel / new import before the async work finishes
    await late;
    expect(results).toEqual([]);
    expect(g.isCurrent(first)).toBe(false);
    expect(g.isCurrent(g.current())).toBe(true);
  });
});

describe('documented resource limits', () => {
  it('match the spec demo limits', () => {
    expect(DEFAULT_LIMITS).toEqual({
      maxFileBytes: 20 * 1024 * 1024,
      maxPdfPages: 10,
      maxPagePixels: 12_000_000,
      maxAggregatePixels: 24_000_000,
      maxPageDimension: 10_000,
      ocrTimeoutMs: 60_000,
      pdfTargetScale: 2.5,
    });
    expect(Object.isFrozen(DEFAULT_LIMITS)).toBe(true);
  });
  it('aggregate raster budget allows two max-size pages but not more', () => {
    const page = (w: number, h: number) => ({ widthPx: w, heightPx: h }) as RenderedPage;
    expect(() => checkAggregateBudget([page(4000, 3000)], page(4000, 3000), DEFAULT_LIMITS)).not.toThrow();
    expect(() => checkAggregateBudget([page(4000, 3000), page(1000, 1000)], page(4000, 3000), DEFAULT_LIMITS)).toThrow(
      /budget/,
    );
  });
});
