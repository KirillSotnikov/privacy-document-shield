/**
 * M9 Session — loads one active document from a user-selected File:
 * intake checks → decode/open → on-demand page rendering. All data stays in
 * memory; nothing is persisted.
 */
import type { DocumentKind, RenderedPage } from '../../types/contracts';
import { SafeError } from '../intake/errors';
import { checkDescriptor, inspectFile } from '../intake/intake';
import type { ResourceLimits } from '../intake/limits';
import { createPageCanvas, decodeImage, releaseCanvas } from '../renderer/image';
import { openPdf, type NativeTextItem, type PageSize } from '../renderer/pdf';
import type { PageAppearanceResult } from '../inspection/annotationAppearance';
import type { DocumentFinding } from '../detection/types';
import { inspectImage } from '../inspection/imageMetadata';

export type { PageSize, NativeTextItem };

export interface LoadedDocument {
  kind: DocumentKind;
  pageCount: number;
  fileSizeBytes: number;
  /**
   * Full-resolution page raster for OCR and export. Hand it back with
   * `releasePage()` when done (PDF rasters are freed; the single image raster
   * is owned by the document and kept until `dispose()`).
   */
  getPage(pageIndex: number): Promise<RenderedPage>;
  releasePage(page: RenderedPage): void;
  /** Page geometry (full-resolution raster size and physical size) without keeping a raster. */
  getPageSize(pageIndex: number): Promise<PageSize>;
  /**
   * A display copy of the page at most `targetWidthPx` wide (never above full
   * resolution). The caller owns the returned canvas and must release it.
   */
  renderPreview(pageIndex: number, targetWidthPx: number): Promise<HTMLCanvasElement>;
  /** Embedded (native) text of a PDF page in raster pixels; null for images. Transient. */
  nativeText(pageIndex: number): Promise<NativeTextItem[] | null>;
  /** Hidden-content and metadata inspection (findings never contain raw values). */
  inspectHiddenContent(): Promise<DocumentFinding[]>;
  /** Visible annotation/form-field areas of a PDF page; null for images (no annotations). */
  annotationAppearance(pageIndex: number): Promise<PageAppearanceResult | null>;
  dispose(): Promise<void>;
}

export async function loadDocument(file: File, limits: ResourceLimits): Promise<LoadedDocument> {
  // Metadata checks first so oversized files are never read into memory.
  checkDescriptor({ name: file.name, type: file.type, size: file.size }, limits);
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new SafeError('read-failed');
  }
  const intake = inspectFile({ name: file.name, type: file.type, size: file.size }, bytes, limits);

  if (intake.kind === 'pdf') {
    const pdf = await openPdf(bytes, limits);
    return {
      kind: 'pdf',
      pageCount: pdf.pageCount,
      fileSizeBytes: file.size,
      getPage: (i) => pdf.renderPage(i),
      releasePage: (p) => releaseCanvas(p.canvas),
      getPageSize: (i) => pdf.pageSize(i),
      renderPreview: (i, w) => pdf.renderPreview(i, w),
      nativeText: (i) => pdf.textItems(i),
      inspectHiddenContent: () => pdf.inspect(),
      annotationAppearance: (i) => pdf.annotationAppearance(i),
      dispose: () => pdf.destroy(),
    };
  }

  let page: RenderedPage | null = await decodeImage(bytes, intake.kind, intake.headerDimensions!, limits);
  // Metadata is summarised once from the bytes we already hold; the bytes are not retained.
  const imageFindings = inspectImage(bytes, intake.kind);
  return {
    kind: intake.kind,
    pageCount: 1,
    fileSizeBytes: file.size,
    async getPage(i) {
      if (i !== 0 || !page) throw new SafeError('render-failed');
      return page;
    },
    releasePage() {
      // The image raster belongs to the document; it is released by dispose().
    },
    async getPageSize(i) {
      if (i !== 0 || !page) throw new SafeError('render-failed');
      return { widthPx: page.widthPx, heightPx: page.heightPx, widthPt: page.widthPt, heightPt: page.heightPt };
    },
    async renderPreview(i, targetWidthPx) {
      if (i !== 0 || !page) throw new SafeError('render-failed');
      return downscaleCopy(page.canvas, targetWidthPx);
    },
    async nativeText() {
      return null;
    },
    async inspectHiddenContent() {
      return imageFindings;
    },
    async annotationAppearance() {
      return null;
    },
    async dispose() {
      releaseCanvas(page?.canvas);
      page = null;
    },
  };
}

/**
 * Aggregate raster budget: while switching pages the outgoing and incoming
 * rasters briefly coexist. Their total must stay within maxAggregatePixels.
 */
export function checkAggregateBudget(
  retained: readonly RenderedPage[],
  incoming: RenderedPage,
  limits: ResourceLimits,
): void {
  const total = [...retained, incoming].reduce((s, p) => s + p.widthPx * p.heightPx, 0);
  if (total > limits.maxAggregatePixels) throw new SafeError('raster-budget-exceeded');
}

/** Display copy of a raster, at most `targetWidthPx` wide (never upscaled). */
export function downscaleCopy(source: HTMLCanvasElement, targetWidthPx: number): HTMLCanvasElement {
  const k = Math.min(1, Math.max(16, Math.floor(targetWidthPx)) / source.width);
  const canvas = createPageCanvas();
  canvas.width = Math.max(1, Math.round(source.width * k));
  canvas.height = Math.max(1, Math.round(source.height * k));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    releaseCanvas(canvas);
    throw new SafeError('render-failed');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}
