/**
 * M2 Renderer — PDF via PDF.js (W4-07).
 *
 * - The PDF.js worker, fonts, CMaps and wasm decoders are served from this
 *   origin; nothing is loaded from a CDN.
 * - Only the page raster is produced: no text layer, HTML annotation/form layer,
 *   XFA or scripting. Annotation and form-field *appearances* are drawn into the
 *   raster (AnnotationMode.ENABLE, set explicitly for every render), so the
 *   preview, OCR detection and the export all see the same pixels; see
 *   inspection/annotationAppearance.ts for how those areas are reported. PDF JavaScript is never executed (the app has no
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
import { findAppearanceRegions, type AnnotationBox, type PageAppearanceResult } from '../inspection/annotationAppearance';
import { SafeError } from '../intake/errors';
import type { ResourceLimits } from '../intake/limits';
import { constrainedPdfScale, orientationOf } from './geometry';
import { createPageCanvas, releaseCanvas } from './image';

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
  /**
   * Areas where annotation or form-field appearances change the page raster
   * (compares renders with and without annotations at export resolution).
   * Throws SafeError('render-failed') when the page cannot be analysed.
   */
  annotationAppearance(pageIndex: number): Promise<PageAppearanceResult>;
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

  const draw = async (
    pageIndex: number,
    scale: number,
    width: number,
    height: number,
    annotationMode: number = pdfjs.AnnotationMode.ENABLE,
  ) => {
    const page = await doc.getPage(pageIndex + 1);
    const canvas = createPageCanvas();
    try {
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) throw new SafeError('render-failed');
      await page.render({ canvas, canvasContext: ctx, viewport: page.getViewport({ scale }), background: '#ffffff', annotationMode })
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
    annotationAppearance: (pageIndex) =>
      enqueue(async (): Promise<PageAppearanceResult> => {
        let withA: HTMLCanvasElement | null = null;
        let withoutA: HTMLCanvasElement | null = null;
        try {
          const size = await sizeOf(pageIndex);
          const page = await doc.getPage(pageIndex + 1);
          let boxes: AnnotationBox[];
          try {
            const viewport = page.getViewport({ scale: size.scale });
            const anns = (await page.getAnnotations({ intent: 'display' })) as {
              subtype?: string;
              rect?: number[];
              fieldType?: string;
            }[];
            boxes = anns
              .filter((a) => a.subtype !== 'Popup')
              .map((a) => {
                const r = Array.isArray(a.rect) && a.rect.length === 4 ? a.rect : [NaN, NaN, NaN, NaN];
                // Page rotation is a multiple of 90°, so two opposite corners still span the area.
                const [x0, y0] = viewport.convertToViewportPoint(r[0]!, r[1]!) as number[];
                const [x1, y1] = viewport.convertToViewportPoint(r[2]!, r[3]!) as number[];
                const subtype = typeof a.subtype === 'string' ? a.subtype.slice(0, 40) : 'Other';
                return {
                  kind: subtype === 'Widget' ? ('form-field' as const) : ('annotation' as const),
                  subtype,
                  ...(typeof a.fieldType === 'string' ? { fieldType: a.fieldType.slice(0, 8) } : {}),
                  box: { x0: x0!, y0: y0!, x1: x1!, y1: y1! },
                };
              });
          } finally {
            page.cleanup();
          }
          if (boxes.length === 0) return { pageIndex, annotations: 0, notVisible: 0, regions: [] };
          // Both renders go through the same code path and resolution as the export raster.
          withA = await draw(pageIndex, size.scale, size.widthPx, size.heightPx, pdfjs.AnnotationMode.ENABLE);
          withoutA = await draw(pageIndex, size.scale, size.widthPx, size.heightPx, pdfjs.AnnotationMode.DISABLE);
          const read = (c: HTMLCanvasElement) => {
            const ctx = c.getContext('2d');
            if (!ctx) throw new SafeError('render-failed');
            return ctx.getImageData(0, 0, size.widthPx, size.heightPx).data;
          };
          const { regions, notVisible } = findAppearanceRegions(pageIndex, read(withA), read(withoutA), size.widthPx, size.heightPx, boxes);
          return { pageIndex, annotations: boxes.length, notVisible, regions };
        } catch (err) {
          throw err instanceof SafeError ? err : new SafeError('render-failed');
        } finally {
          releaseCanvas(withA);
          releaseCanvas(withoutA);
        }
      }),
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
