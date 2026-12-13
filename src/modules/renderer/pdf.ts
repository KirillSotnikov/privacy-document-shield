/**
 * M2 Renderer — PDF via PDF.js (W4-07).
 *
 * - The PDF.js worker, fonts, CMaps and wasm decoders are served from this
 *   origin; nothing is loaded from a CDN.
 * - Only the page raster is produced: no text layer, annotation/form layer,
 *   XFA or scripting. PDF JavaScript is never executed (the app has no
 *   scripting sandbox enabled) and the PDF's text layer is never used.
 * - Encrypted PDFs are rejected; page count is limited; render scale is
 *   constrained by the per-page pixel budget before rendering.
 * - Pages are rendered on demand. All renders of one document go through a
 *   single queue (concurrency 1), so OCR rasters, viewer previews and
 *   thumbnails never decode in parallel. Callers own and release canvases.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PixelBox, RenderedPage } from '../../types/contracts';
import type { DocumentFinding } from '../detection/types';
import { inspectPdf } from '../inspection/pdfInspect';
import { SafeError } from '../intake/errors';
import type { ResourceLimits } from '../intake/limits';
import { constrainedPdfScale, orientationOf } from './geometry';
import { createPageCanvas } from './image';

export interface PageSize {
  /** Size of the full-resolution raster (OCR / export). */
  widthPx: number;
  heightPx: number;
  widthPt: number;
  heightPt: number;
}

export interface PdfHandle {
  pageCount: number;
  /** Full-resolution raster (≈180 DPI) used for OCR and export. */
  renderPage(pageIndex: number): Promise<RenderedPage>;
  /** Raster scaled so its width is at most `targetWidthPx` (never above full resolution). */
  renderPreview(pageIndex: number, targetWidthPx: number): Promise<HTMLCanvasElement>;
  /** Page geometry without rendering. */
  pageSize(pageIndex: number): Promise<PageSize>;
  /**
   * Embedded text items mapped to full-resolution raster pixels (no rendering).
   * Text is transient: used for detection, never stored or logged.
   */
  textItems(pageIndex: number): Promise<NativeTextItem[]>;
  /** Hidden-content inspection (metadata, attachments, scripts, …). */
  inspect(): Promise<DocumentFinding[]>;
  destroy(): Promise<void>;
}

export interface NativeTextItem {
  str: string;
  /** Raster-pixel box of the whole item (font-metric estimate). */
  bbox: PixelBox;
  /** False when the item is rotated or skewed (geometry not reliable enough for masks). */
  upright: boolean;
}

/** Hard cap on embedded text items per page (hostile PDFs can contain millions). */
const MAX_TEXT_ITEMS = 20_000;

let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;

export async function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]).then(([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

/** Hardened PDF.js options shared by the renderer and the output validator. */
export function pdfDocumentParams(bytes: Uint8Array, limits: ResourceLimits) {
  const base = (p: string) => new URL(p, document.baseURI).href;
  return {
    data: bytes.slice(), // PDF.js transfers the buffer to its worker; keep ours intact
    cMapUrl: base('vendor/pdfjs/cmaps/'),
    standardFontDataUrl: base('vendor/pdfjs/standard_fonts/'),
    wasmUrl: base('vendor/pdfjs/wasm/'),
    iccUrl: base('vendor/pdfjs/iccs/'),
    useSystemFonts: false,
    enableXfa: false,
    disableAutoFetch: true,
    disableStream: true,
    disableRange: true,
    stopAtErrors: true,
    maxImageSize: limits.maxPagePixels,
    disableWorkerRendering: true,
    verbosity: 0, // errors only; PDF.js messages never include document text
  };
}

export async function openPdf(bytes: Uint8Array, limits: ResourceLimits): Promise<PdfHandle> {
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument(pdfDocumentParams(bytes, limits));

  let doc: PDFDocumentProxy;
  try {
    doc = await task.promise;
  } catch (err) {
    await task.destroy().catch(() => undefined);
    if (err instanceof pdfjs.PasswordException) throw new SafeError('pdf-encrypted');
    throw new SafeError('corrupt-file');
  }

  if (doc.numPages < 1) {
    await task.destroy();
    throw new SafeError('pdf-no-pages');
  }
  if (doc.numPages > limits.maxPdfPages) {
    await task.destroy();
    throw new SafeError('pdf-too-many-pages', { maxPages: limits.maxPdfPages });
  }

  let queue: Promise<unknown> = Promise.resolve();
  /** Serialise every render of this document (bounded concurrency = 1). */
  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job, job);
    queue = run.catch(() => undefined);
    return run;
  };
  const sizes = new Map<number, PageSize & { scale: number }>();

  const sizeOf = async (pageIndex: number) => {
    if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= doc.numPages) {
      throw new SafeError('render-failed');
    }
    const cached = sizes.get(pageIndex);
    if (cached) return cached;
    const page = await doc.getPage(pageIndex + 1); // PDF.js pages are one-based
    const unscaled = page.getViewport({ scale: 1 });
    const scale = constrainedPdfScale(
      unscaled.width,
      unscaled.height,
      limits.pdfTargetScale,
      limits.maxPagePixels,
      limits.maxPageDimension,
    );
    const viewport = page.getViewport({ scale });
    const size = {
      widthPx: Math.floor(viewport.width),
      heightPx: Math.floor(viewport.height),
      widthPt: unscaled.width,
      heightPt: unscaled.height,
      scale,
    };
    if (size.widthPx < 1 || size.heightPx < 1 || size.widthPx * size.heightPx > limits.maxPagePixels) {
      throw new SafeError('dimensions-too-large', {
        limit: `${(limits.maxPagePixels / 1e6).toFixed(0)} MP per page`,
      });
    }
    sizes.set(pageIndex, size);
    return size;
  };

  const draw = async (pageIndex: number, scale: number, width: number, height: number) => {
    const page = await doc.getPage(pageIndex + 1);
    const canvas = createPageCanvas();
    try {
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new SafeError('render-failed');
      await page.render({ canvas, canvasContext: ctx, viewport: page.getViewport({ scale }), background: '#ffffff' })
        .promise;
      return canvas;
    } catch (err) {
      canvas.width = 0;
      canvas.height = 0;
      if (err instanceof SafeError) throw err;
      throw new SafeError('render-failed');
    } finally {
      page.cleanup();
    }
  };

  return {
    pageCount: doc.numPages,
    pageSize: async (pageIndex) => {
      try {
        const { widthPx, heightPx, widthPt, heightPt } = await sizeOf(pageIndex);
        return { widthPx, heightPx, widthPt, heightPt };
      } catch (err) {
        throw err instanceof SafeError ? err : new SafeError('render-failed');
      }
    },
    textItems: (pageIndex) =>
      enqueue(async () => {
        const size = await sizeOf(pageIndex);
        const page = await doc.getPage(pageIndex + 1);
        try {
          const viewport = page.getViewport({ scale: size.scale });
          const content = await page.getTextContent();
          const out: NativeTextItem[] = [];
          for (const item of content.items) {
            if (out.length >= MAX_TEXT_ITEMS) break;
            if (!('str' in item) || !item.str || !item.str.trim()) continue;
            const t = pdfjs.Util.transform(viewport.transform, item.transform) as number[];
            const [a, b, c, d, e, f] = t as [number, number, number, number, number, number];
            const fontH = Math.hypot(c, d);
            const scaleX = Math.hypot(a, b);
            const upright = a > 0 && Math.abs(b) < 0.05 * scaleX && Math.abs(c) < 0.05 * fontH;
            const w = item.width * size.scale;
            out.push({
              str: item.str.slice(0, 2000),
              bbox: { x0: e, y0: f - fontH * 0.85, x1: e + w, y1: f + fontH * 0.2 },
              upright,
            });
          }
          return out;
        } catch (err) {
          throw err instanceof SafeError ? err : new SafeError('render-failed');
        } finally {
          page.cleanup();
        }
      }),
    inspect: () => enqueue(() => inspectPdf(doc, bytes)),
    renderPage: (pageIndex) =>
      enqueue(async (): Promise<RenderedPage> => {
        try {
          const size = await sizeOf(pageIndex);
          const canvas = await draw(pageIndex, size.scale, size.widthPx, size.heightPx);
          return {
            pageIndex,
            widthPx: size.widthPx,
            heightPx: size.heightPx,
            orientation: orientationOf(size.widthPx, size.heightPx),
            widthPt: size.widthPt,
            heightPt: size.heightPt,
            canvas,
          };
        } catch (err) {
          throw err instanceof SafeError ? err : new SafeError('render-failed');
        }
      }),
    renderPreview: (pageIndex, targetWidthPx) =>
      enqueue(async () => {
        try {
          const size = await sizeOf(pageIndex);
          const k = Math.min(1, Math.max(16, Math.floor(targetWidthPx)) / size.widthPx);
          const width = Math.max(1, Math.round(size.widthPx * k));
          const height = Math.max(1, Math.round(size.heightPx * k));
          return await draw(pageIndex, size.scale * (width / size.widthPx), width, height);
        } catch (err) {
          throw err instanceof SafeError ? err : new SafeError('render-failed');
        }
      }),
    async destroy() {
      await task.destroy().catch(() => undefined);
    },
  };
}
