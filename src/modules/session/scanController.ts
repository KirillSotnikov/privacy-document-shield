/**
 * Document-wide automatic scanning: renders each page at full resolution,
 * runs local OCR, runs detection, reports the result and releases the raster
 * before moving on.
 *
 * - Sequential (concurrency 1): at most one full-resolution OCR raster exists
 *   at a time, which keeps memory bounded for multi-page PDFs.
 * - Results are cached by the caller; a page is only ever queued again by an
 *   explicit retry, so navigation never repeats OCR.
 * - Duplicate requests for a page that is queued or running are ignored.
 * - `cancel()` / `dispose()` abort the running page and drop the queue; every
 *   callback is gated on a run token so late results from an aborted page, a
 *   cancelled run or a previous document can never be reported.
 *
 * Framework-free: the UI wires the events into its reducer, and unit tests drive
 * it with stubs.
 */
import type { Candidate, OcrPageResult, RenderedPage } from '../../types/contracts';
import { toSafeError } from '../intake/errors';
import type { OcrSummary } from './processing';

export interface ScanDeps {
  getPage(pageIndex: number): Promise<RenderedPage>;
  releasePage(page: RenderedPage): void;
  recognize(
    page: RenderedPage,
    opts: { signal: AbortSignal; onProgress(stage: string, progress: number): void },
  ): Promise<OcrPageResult>;
  /** Detection on the OCR result (the raster is still available, e.g. for barcode decoding). */
  detect(result: OcrPageResult, page: RenderedPage): Candidate[] | Promise<Candidate[]>;
  /** Recognises the engine's own cancellation error. */
  isCancellation(err: unknown): boolean;
}

export interface ScanEvents {
  onPageStarted(pageIndex: number): void;
  onPageProgress(pageIndex: number, stage: string, progress: number): void;
  onPageDone(pageIndex: number, candidates: Candidate[], summary: OcrSummary): void;
  onPageFailed(pageIndex: number, message: string): void;
  /** Queue drained (not called after cancel/dispose). */
  onIdle(): void;
}

export class ScanController {
  private queue: number[] = [];
  private active: number | null = null;
  private abort: AbortController | null = null;
  private token = 0;
  private loop: Promise<void> | null = null;
  private disposed = false;

  constructor(
    private readonly deps: ScanDeps,
    private readonly events: ScanEvents,
  ) {}

  /** Pages waiting or running (for tests and diagnostics). */
  get pending(): number[] {
    return this.active === null ? [...this.queue] : [this.active, ...this.queue];
  }

  get running(): boolean {
    return this.loop !== null;
  }

  /** Queue pages for scanning (in the given order). Returns the pages actually added. */
  enqueue(pageIndexes: readonly number[]): number[] {
    if (this.disposed) return [];
    const added: number[] = [];
    for (const i of pageIndexes) {
      if (i === this.active || this.queue.includes(i) || added.includes(i)) continue;
      added.push(i);
    }
    this.queue.push(...added);
    if (added.length > 0 && !this.loop) {
      const token = this.token;
      this.loop = this.drain(token).finally(() => {
        if (this.token === token) this.loop = null;
      });
    }
    return added;
  }

  /** Abort the running page and drop queued pages. Returns the pages that were stopped. */
  cancel(): number[] {
    const stopped = this.pending;
    this.token++;
    this.queue = [];
    this.active = null;
    this.abort?.abort();
    this.abort = null;
    this.loop = null;
    return stopped;
  }

  dispose(): void {
    this.cancel();
    this.disposed = true;
  }

  /** Resolves when the current run (if any) has finished. */
  whenIdle(): Promise<void> {
    return this.loop ?? Promise.resolve();
  }

  private async drain(token: number): Promise<void> {
    const live = () => this.token === token && !this.disposed;
    while (live() && this.queue.length > 0) {
      const pageIndex = this.queue.shift()!;
      this.active = pageIndex;
      const ac = new AbortController();
      this.abort = ac;
      const ok = () => live() && !ac.signal.aborted;
      this.events.onPageStarted(pageIndex);
      let page: RenderedPage | null = null;
      try {
        page = await this.deps.getPage(pageIndex);
        if (!ok()) continue;
        const result = await this.deps.recognize(page, {
          signal: ac.signal,
          onProgress: (stage, progress) => {
            if (ok()) this.events.onPageProgress(pageIndex, stage, progress);
          },
        });
        if (!ok()) continue;
        const candidates = await this.deps.detect(result, page);
        if (!ok()) continue;
        this.events.onPageDone(pageIndex, candidates, {
          wordCount: result.words.length,
          lineCount: result.lines.length,
          meanConfidence: result.meanConfidence,
          durationMs: result.durationMs,
        });
      } catch (err) {
        if (!ok() || this.deps.isCancellation(err)) continue;
        this.events.onPageFailed(pageIndex, toSafeError(err, 'ocr-failed').message);
      } finally {
        if (page) this.deps.releasePage(page);
        if (this.abort === ac) this.abort = null;
        if (this.active === pageIndex && live()) this.active = null;
      }
    }
    if (live()) this.events.onIdle();
  }
}
