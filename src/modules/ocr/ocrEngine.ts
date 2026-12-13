/**
 * M3 OCR: Tesseract.js worker lifecycle (browser).
 *
 * - All engine files are served from this app's origin (public/vendor, prepared
 *   by `npm run setup:assets`). Every path is set explicitly, so tesseract.js
 *   never falls back to its default CDN URLs.
 * - cacheMethod 'none': the traineddata is NOT written to IndexedDB, so nothing
 *   is persisted between sessions.
 * - Progress comes from Tesseract's own logger messages (no simulated progress).
 * - Cancellation terminates the worker; a fresh worker is created on the next run.
 * - A per-page deadline (limits.ocrTimeoutMs) also terminates the worker.
 */
import { createWorker, OEM, type Worker as TesseractWorker } from 'tesseract.js';
import type { OcrPageResult } from '../../types/contracts';
import { SafeError } from '../intake/errors';
import { toOcrPageResult, type TesseractPageLike } from './spans';

export interface OcrProgress {
  /** Tesseract stage, e.g. "loading tesseract core", "recognizing text". */
  status: string;
  /** 0–1 for the current stage. */
  progress: number;
}

export class OcrCancelledError extends Error {
  constructor() {
    super('OCR cancelled');
    this.name = 'OcrCancelledError';
  }
}

/** Absolute same-origin URLs (worker-relative paths would resolve against the worker script). */
export function localOcrAssetUrls(baseUri: string) {
  const at = (p: string) => new URL(p, baseUri).href;
  return {
    workerPath: at('vendor/tesseract/worker.min.js'),
    corePath: at('vendor/tesseract-core/'),
    langPath: at('vendor/tessdata/'),
  };
}

export class OcrEngine {
  private worker: TesseractWorker | null = null;
  private starting: Promise<TesseractWorker> | null = null;
  private onProgress: ((p: OcrProgress) => void) | null = null;

  private async getWorker(): Promise<TesseractWorker> {
    if (this.worker) return this.worker;
    if (!this.starting) {
      const urls = localOcrAssetUrls(document.baseURI);
      const starting: Promise<TesseractWorker> = createWorker('eng', OEM.LSTM_ONLY, {
        ...urls,
        workerBlobURL: false,
        cacheMethod: 'none',
        gzip: true,
        logger: (m) => this.onProgress?.({ status: m.status, progress: m.progress }),
        // Worker-level errors are surfaced as a generic SafeError by run(); nothing is logged.
        errorHandler: () => undefined,
      }).then((w) => {
        // Only adopt the worker if no terminate()/restart happened while it was starting.
        if (this.starting === starting) this.worker = w;
        return w;
      });
      this.starting = starting;
      starting.catch(() => {
        if (this.starting === starting) this.starting = null;
      });
    }
    return this.starting;
  }

  /**
   * Recognise one rendered page. Resolves with typed words/lines in the
   * canvas's pixel space. Rejects with OcrCancelledError on abort, or SafeError.
   */
  async run(
    canvas: HTMLCanvasElement,
    pageIndex: number,
    opts: { signal: AbortSignal; timeoutMs: number; onProgress: (p: OcrProgress) => void },
  ): Promise<OcrPageResult> {
    const { signal, timeoutMs, onProgress } = opts;
    if (signal.aborted) throw new OcrCancelledError();
    this.onProgress = onProgress;
    const started = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;

    const cancelled = new Promise<never>((_, reject) => {
      onAbort = () => {
        void this.terminate();
        reject(new OcrCancelledError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        void this.terminate();
        reject(new SafeError('ocr-timeout', { seconds: Math.round(timeoutMs / 1000) }));
      }, timeoutMs);
    });
    const work = (async () => {
      const worker = await this.getWorker();
      if (signal.aborted) throw new OcrCancelledError();
      // `blocks: true` is required for word geometry (tesseract.js ≥ 6 returns text only by default).
      const res = await worker.recognize(canvas, {}, { blocks: true, text: false });
      return toOcrPageResult(
        res.data as unknown as TesseractPageLike,
        pageIndex,
        canvas.width,
        canvas.height,
        performance.now() - started,
      );
    })();

    try {
      return await Promise.race([work, cancelled, deadline]);
    } catch (err) {
      if (err instanceof OcrCancelledError || err instanceof SafeError) throw err;
      await this.terminate();
      throw new SafeError('ocr-failed');
    } finally {
      clearTimeout(timer);
      if (onAbort) signal.removeEventListener('abort', onAbort);
      this.onProgress = null;
      work.catch(() => undefined); // a terminated worker's pending job must not surface later
    }
  }

  /** Stop the worker and drop its in-memory model and image data. */
  async terminate(): Promise<void> {
    const w = this.worker;
    const s = this.starting;
    this.worker = null;
    this.starting = null;
    this.onProgress = null;
    try {
      if (w) await w.terminate();
      else if (s) await (await s).terminate();
    } catch {
      // Already terminated or failed to start: nothing else to release.
    }
  }
}
