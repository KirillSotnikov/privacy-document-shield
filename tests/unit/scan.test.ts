/**
 * Document-wide automatic scanning: sequential processing, progressive
 * results, page association, caching (no repeated OCR), cancellation, retry,
 * stale-result protection and raster release. Uses stub OCR (no Tesseract).
 */
import { describe, expect, it } from 'vitest';
import { ScanController, type ScanDeps, type ScanEvents } from '../../src/modules/session/scanController';
import {
  initialProcessingState,
  processingReducer,
  summarizeProcessing,
  type ProcessingAction,
  type ProcessingState,
} from '../../src/modules/session/processing';
import { applyProfile, buildTextPage, createEngine, PROFILES } from '../../src/modules/detection';

const engine = createEngine();
const detectCandidates = (r: OcrPageResult) => applyProfile(engine.analyzePage(buildTextPage(r)), PROFILES.general);
import { SafeError } from '../../src/modules/intake/errors';
import type { OcrPageResult, RenderedPage } from '../../src/types/contracts';
import { stubPage } from '../helpers/ocrStub';

class Cancelled extends Error {}

/** Deferred promise helper. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Each page has one email on it, so candidates reveal which page produced them. */
function pageResult(i: number): OcrPageResult {
  return stubPage(
    [{ y: 100, words: [{ text: 'Email:', x0: 50, width: 120 }, { text: `user${i}@example.com`, x0: 200, width: 400 }] }],
    { pageIndex: i, width: 1000, height: 1300 },
  );
}

function harness(pageCount: number, opts: { manual?: boolean; failPages?: number[] } = {}) {
  let state: ProcessingState = processingReducer(initialProcessingState, { type: 'init', pageCount });
  const log: string[] = [];
  const recognizeCalls: number[] = [];
  const released: number[] = [];
  const live = new Set<number>();
  const pending = new Map<number, ReturnType<typeof deferred<OcrPageResult>>>();
  let maxLive = 0;
  const dispatch = (a: ProcessingAction) => (state = processingReducer(state, a));

  const deps: ScanDeps = {
    getPage: async (i) => {
      live.add(i);
      maxLive = Math.max(maxLive, live.size);
      return { pageIndex: i, widthPx: 1000, heightPx: 1300 } as unknown as RenderedPage;
    },
    releasePage: (p) => {
      live.delete(p.pageIndex);
      released.push(p.pageIndex);
    },
    recognize: async (page, o) => {
      recognizeCalls.push(page.pageIndex);
      o.onProgress('recognizing text', 0.5);
      if (opts.failPages?.includes(page.pageIndex)) throw new SafeError('ocr-timeout', { seconds: 60 });
      if (!opts.manual) return pageResult(page.pageIndex);
      const d = deferred<OcrPageResult>();
      pending.set(page.pageIndex, d);
      o.signal.addEventListener('abort', () => d.reject(new Cancelled()));
      return d.promise;
    },
    detect: (r) => detectCandidates(r),
    isCancellation: (e) => e instanceof Cancelled,
  };
  let idle = 0;
  const events: ScanEvents = {
    onPageStarted: (i) => {
      log.push(`start ${i}`);
      dispatch({ type: 'page-started', pageIndex: i });
    },
    onPageProgress: (i, stage, progress) => dispatch({ type: 'page-progress', pageIndex: i, stage, progress }),
    onPageDone: (i, candidates, summary) => {
      log.push(`done ${i}:${candidates.map((c) => `${c.pageIndex}/${c.text}`).join(',')}`);
      dispatch({ type: 'page-done', pageIndex: i, candidates, summary });
    },
    onPageFailed: (i, message) => {
      log.push(`fail ${i}`);
      dispatch({ type: 'page-failed', pageIndex: i, message });
    },
    onIdle: () => idle++,
  };
  const scan = new ScanController(deps, events);
  return {
    scan,
    log,
    recognizeCalls,
    released,
    pending,
    get state() {
      return state;
    },
    dispatch,
    get maxLive() {
      return maxLive;
    },
    get live() {
      return live;
    },
    get idle() {
      return idle;
    },
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('ScanController', () => {
  it('scans every page sequentially and reports results progressively with the right page', async () => {
    const h = harness(3);
    h.scan.enqueue([0, 1, 2]);
    await h.scan.whenIdle();
    expect(h.log).toEqual([
      'start 0',
      'done 0:0/user0@example.com',
      'start 1',
      'done 1:1/user1@example.com',
      'start 2',
      'done 2:2/user2@example.com',
    ]);
    expect(h.maxLive).toBe(1); // never more than one full-resolution raster at a time
    expect(h.released).toEqual([0, 1, 2]);
    expect(h.idle).toBe(1);
    const s = summarizeProcessing(h.state);
    expect(s).toMatchObject({ total: 3, done: 3, complete: true, resolved: true, inProgress: false, candidateCount: 3 });
    // The OCR word list is not kept, only counts.
    expect(h.state.pages[1]!.summary).toMatchObject({ wordCount: 2, lineCount: 1 });
  });

  it('shows progress while a page is scanning (results appear page by page)', async () => {
    const h = harness(2, { manual: true });
    h.scan.enqueue([0, 1]);
    await tick();
    expect(h.state.pages.map((p) => p.status)).toEqual(['scanning', 'queued']);
    expect(h.state.pages[0]!.progress).toBe(0.5);
    expect(summarizeProcessing(h.state)).toMatchObject({ activePage: 0, inProgress: true, complete: false, resolved: false });
    h.pending.get(0)!.resolve(pageResult(0));
    await tick();
    await tick();
    expect(h.state.pages.map((p) => p.status)).toEqual(['done', 'scanning']);
    expect(h.state.pages[0]!.candidates).toHaveLength(1);
    h.pending.get(1)!.resolve(pageResult(1));
    await h.scan.whenIdle();
    expect(summarizeProcessing(h.state).complete).toBe(true);
  });

  it('ignores duplicate requests for queued or running pages (no repeated OCR)', async () => {
    const h = harness(3, { manual: true });
    expect(h.scan.enqueue([0, 1, 1, 2])).toEqual([0, 1, 2]);
    await tick();
    expect(h.scan.enqueue([0, 1, 2])).toEqual([]);
    for (const i of [0, 1, 2]) {
      await tick();
      h.pending.get(i)!.resolve(pageResult(i));
      await tick();
      await tick();
    }
    await h.scan.whenIdle();
    expect(h.recognizeCalls).toEqual([0, 1, 2]);
  });

  it('continues after a failed page and reports a safe message', async () => {
    const h = harness(3, { failPages: [1] });
    h.scan.enqueue([0, 1, 2]);
    await h.scan.whenIdle();
    expect(h.state.pages.map((p) => p.status)).toEqual(['done', 'failed', 'done']);
    expect(h.state.pages[1]!.error).toMatch(/longer than 60 s/);
    const s = summarizeProcessing(h.state);
    expect(s).toMatchObject({ complete: false, resolved: false, unresolvedPages: [1] });
    expect(h.released).toEqual([0, 1, 2]);
  });

  it('cancel stops the running page, drops the queue and ignores late results', async () => {
    const h = harness(3, { manual: true });
    h.scan.enqueue([0, 1, 2]);
    await tick();
    const late = h.pending.get(0)!;
    expect(h.scan.cancel()).toEqual([0, 1, 2]);
    h.dispatch({ type: 'cancelled' });
    late.resolve(pageResult(0)); // a late result from the aborted job
    await tick();
    await tick();
    expect(h.log).toEqual(['start 0']);
    expect(h.state.pages.map((p) => p.status)).toEqual(['cancelled', 'cancelled', 'cancelled']);
    expect(h.recognizeCalls).toEqual([0]);
    expect(h.live.size).toBe(0); // the page raster was released
    expect(h.idle).toBe(0);
    expect(summarizeProcessing(h.state)).toMatchObject({ inProgress: false, resolved: false, unresolvedPages: [0, 1, 2] });
  });

  it('retry after cancel scans the remaining pages', async () => {
    const h = harness(2, { manual: true });
    h.scan.enqueue([0, 1]);
    await tick();
    h.scan.cancel();
    h.dispatch({ type: 'cancelled' });
    h.dispatch({ type: 'retry', pageIndexes: [0, 1] });
    h.scan.enqueue([0, 1]);
    await tick();
    h.pending.get(0)!.resolve(pageResult(0));
    await tick();
    await tick();
    h.pending.get(1)!.resolve(pageResult(1));
    await h.scan.whenIdle();
    expect(summarizeProcessing(h.state).complete).toBe(true);
  });

  it('dispose (reset / new document) prevents any further events', async () => {
    const h = harness(2, { manual: true });
    h.scan.enqueue([0, 1]);
    await tick();
    const late = h.pending.get(0)!;
    h.scan.dispose();
    late.resolve(pageResult(0));
    await tick();
    expect(h.log).toEqual(['start 0']);
    expect(h.scan.enqueue([0])).toEqual([]);
  });
});

describe('processing reducer', () => {
  it('requires an explicit resolution for unscanned pages before approval is possible', () => {
    let s = processingReducer(initialProcessingState, { type: 'init', pageCount: 2 });
    s = processingReducer(s, { type: 'page-started', pageIndex: 0 });
    s = processingReducer(s, { type: 'page-done', pageIndex: 0, candidates: [], summary: { wordCount: 1, lineCount: 1, meanConfidence: 90, durationMs: 5 } });
    s = processingReducer(s, { type: 'page-failed', pageIndex: 1, message: 'Text recognition failed.' });
    expect(summarizeProcessing(s)).toMatchObject({ resolved: false, unresolvedPages: [1] });
    s = processingReducer(s, { type: 'manual-review', pageIndex: 1, value: true });
    expect(summarizeProcessing(s)).toMatchObject({ resolved: true, complete: false, unresolvedPages: [] });
    // Manual review cannot be set on a scanned page.
    expect(processingReducer(s, { type: 'manual-review', pageIndex: 0, value: true })).toBe(s);
    // Retrying clears the flag and the page is queued again.
    s = processingReducer(s, { type: 'retry', pageIndexes: [1] });
    expect(s.pages[1]).toMatchObject({ status: 'queued', manualReview: false });
    expect(summarizeProcessing(s).inProgress).toBe(true);
  });
  it('progress for a page that is not scanning is ignored (stale progress)', () => {
    const s = processingReducer(initialProcessingState, { type: 'init', pageCount: 1 });
    expect(processingReducer(s, { type: 'page-progress', pageIndex: 0, stage: 'x', progress: 1 })).toBe(s);
  });
  it('a partially scanned document is never reported complete', () => {
    let s = processingReducer(initialProcessingState, { type: 'init', pageCount: 3 });
    s = processingReducer(s, { type: 'page-done', pageIndex: 0, candidates: [], summary: { wordCount: 0, lineCount: 0, meanConfidence: null, durationMs: 1 } });
    s = processingReducer(s, { type: 'cancelled' });
    expect(summarizeProcessing(s)).toMatchObject({ done: 1, cancelled: 2, complete: false, resolved: false });
  });
});
