/**
 * Export pipeline (browser): sanitize → encode a fresh PDF → validate the bytes.
 * The caller may offer the bytes for download ONLY if `passed` is true.
 *
 * For every page of the document:
 *   1. get the page raster (PDF pages are re-rendered one at a time),
 *   2. copy its pixels and burn in the approved masks (M6, sanitizer),
 *   3. compress the RGB pixels (Flate, lossless).
 * Then build a new image-only PDF (M7) and run all validator checks (M8) on the
 * resulting bytes: allowlist structure + exact mask pixels, independent PDF.js
 * re-open, and PDF.js re-render of the masked regions.
 */
import type { Mask, PixelBox } from '../../types/contracts';
import type { ResourceLimits } from '../intake/limits';
import type { LoadedDocument } from '../session/documentLoader';
import { normalizedToPixelRect } from '../renderer/geometry';
import { loadPdfJs, pdfDocumentParams } from '../renderer/pdf';
import { applyMasksRgba, rgbaToRgb } from '../sanitizer/sanitize';
import { inspectWithPdfJs, type PdfDocLike } from '../validator/pdfjsInspect';
import { renderCheck } from '../validator/renderCheck';
import { validateStructureAndPixels, type ExpectedPage, type ValidationCheck } from '../validator/structure';
import { deflate, inflate } from './codec';
import { buildImagePdf, type EncodedPage } from './pdfEncoder';
import { SafeError } from '../intake/errors';

export interface ExportResult {
  bytes: Uint8Array;
  checks: ValidationCheck[];
  passed: boolean;
  pageCount: number;
  maskCount: number;
}

export class ExportCancelledError extends Error {}

export type ExportStage = 'applying' | 'encoding' | 'verifying';
/** Deliberate defects for negative tests (test builds only). */
export type ExportFault = 'skip-first-mask';

export async function exportMaskedPdf(
  doc: LoadedDocument,
  masks: readonly Mask[],
  opts: {
    limits: ResourceLimits;
    onStage(stage: ExportStage, detail?: { page: number; pageCount: number }): void;
    isCancelled(): boolean;
    /**
     * TEST BUILDS ONLY (see testFaults.ts): simulate a sanitizer defect so the
     * validator's blocking behaviour can be exercised end to end. Always
     * undefined in the production bundle.
     */
    fault?: ExportFault;
  },
): Promise<ExportResult> {
  if (masks.length === 0) throw new SafeError('render-failed');
  if (masks.some((m) => m.pageIndex < 0 || m.pageIndex >= doc.pageCount)) throw new SafeError('render-failed');
  const check = () => {
    if (opts.isCancelled()) throw new ExportCancelledError();
  };

  const firstMaskedPage = Math.min(...masks.map((m) => m.pageIndex));
  const encoded: EncodedPage[] = [];
  const expected: ExpectedPage[] = [];
  for (let i = 0; i < doc.pageCount; i++) {
    opts.onStage('applying', { page: i + 1, pageCount: doc.pageCount });
    const page = await doc.getPage(i);
    try {
      check();
      const ctx = page.canvas.getContext('2d');
      if (!ctx) throw new SafeError('render-failed');
      const rgba = ctx.getImageData(0, 0, page.widthPx, page.heightPx).data;
      const rects: PixelBox[] = masks
        .filter((m) => m.pageIndex === i)
        .map((m) => normalizedToPixelRect(m.region, page.widthPx, page.heightPx));
      // Fault injection (test builds only): the expectations keep every rect, so the validator must catch it.
      const burned = opts.fault === 'skip-first-mask' && i === firstMaskedPage ? rects.slice(1) : rects;
      const rgb = rgbaToRgb(applyMasksRgba(rgba, page.widthPx, page.heightPx, burned), page.widthPx, page.heightPx);
      encoded.push({
        widthPx: page.widthPx,
        heightPx: page.heightPx,
        widthPt: page.widthPt,
        heightPt: page.heightPt,
        rgbDeflated: await deflate(rgb),
      });
      expected.push({ widthPx: page.widthPx, heightPx: page.heightPx, widthPt: page.widthPt, heightPt: page.heightPt, maskRects: rects });
    } finally {
      doc.releasePage(page);
    }
    check();
  }

  opts.onStage('encoding');
  const bytes = buildImagePdf(encoded);
  check();

  opts.onStage('verifying');
  const checks = await validateStructureAndPixels(bytes, expected, inflate);
  check();
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument(pdfDocumentParams(bytes, opts.limits));
  try {
    const out = await task.promise;
    checks.push(await inspectWithPdfJs(out as unknown as PdfDocLike, expected));
    check();
    checks.push(await renderCheck(out, expected));
  } catch (err) {
    if (err instanceof ExportCancelledError) throw err;
    checks.push({ id: 'pdfjs-reopen', label: 'Re-opened with PDF.js', passed: false, detail: 'the exported file could not be opened' });
  } finally {
    await task.destroy().catch(() => undefined);
  }
  check();

  return {
    bytes,
    checks,
    passed: checks.length === 4 && checks.every((c) => c.passed),
    pageCount: doc.pageCount,
    maskCount: masks.length,
  };
}
