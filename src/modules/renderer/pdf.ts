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
 * - Pages are rendered on demand, one at a time; the caller releases the
 *   previous page's canvas, so at most one page raster is retained.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { RenderedPage } from '../../types/contracts';
import { SafeError } from '../intake/errors';
import type { ResourceLimits } from '../intake/limits';
import { constrainedPdfScale, orientationOf } from './geometry';
import { createPageCanvas } from './image';

export interface PdfHandle {
  pageCount: number;
  renderPage(pageIndex: number): Promise<RenderedPage>;
  destroy(): Promise<void>;
}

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

  return {
    pageCount: doc.numPages,
    async renderPage(pageIndex: number): Promise<RenderedPage> {
      if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= doc.numPages) {
        throw new SafeError('render-failed');
      }
      const page = await doc.getPage(pageIndex + 1); // PDF.js pages are one-based
      try {
        const unscaled = page.getViewport({ scale: 1 });
        const scale = constrainedPdfScale(
          unscaled.width,
          unscaled.height,
          limits.pdfTargetScale,
          limits.maxPagePixels,
          limits.maxPageDimension,
        );
        const viewport = page.getViewport({ scale });
        const width = Math.floor(viewport.width);
        const height = Math.floor(viewport.height);
        if (width < 1 || height < 1 || width * height > limits.maxPagePixels) {
          throw new SafeError('dimensions-too-large', {
            limit: `${(limits.maxPagePixels / 1e6).toFixed(0)} MP per page`,
          });
        }
        const canvas = createPageCanvas();
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) throw new SafeError('render-failed');
        await page.render({ canvas, canvasContext: ctx, viewport, background: '#ffffff' }).promise;
        return {
          pageIndex,
          widthPx: width,
          heightPx: height,
          orientation: orientationOf(width, height),
          widthPt: unscaled.width,
          heightPt: unscaled.height,
          canvas,
        };
      } catch (err) {
        if (err instanceof SafeError) throw err;
        throw new SafeError('render-failed');
      } finally {
        page.cleanup();
      }
    },
    async destroy() {
      await task.destroy().catch(() => undefined);
    },
  };
}
