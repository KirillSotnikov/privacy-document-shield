/**
 * M9 Session — loads one active document from a user-selected File:
 * intake checks → decode/open → on-demand page rendering. All data stays in
 * memory; nothing is persisted.
 */
import type { DocumentKind, RenderedPage } from '../../types/contracts';
import { SafeError } from '../intake/errors';
import { checkDescriptor, inspectFile } from '../intake/intake';
import type { ResourceLimits } from '../intake/limits';
import { decodeImage, releaseCanvas } from '../renderer/image';
import { openPdf } from '../renderer/pdf';

export interface LoadedDocument {
  kind: DocumentKind;
  pageCount: number;
  fileSizeBytes: number;
  /** Render (PDF) or return (image) the page raster. Caller owns the canvas. */
  getPage(pageIndex: number): Promise<RenderedPage>;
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
      dispose: () => pdf.destroy(),
    };
  }

  let page: RenderedPage | null = await decodeImage(bytes, intake.kind, intake.headerDimensions!, limits);
  return {
    kind: intake.kind,
    pageCount: 1,
    fileSizeBytes: file.size,
    async getPage(i) {
      if (i !== 0 || !page) throw new SafeError('render-failed');
      return page;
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
