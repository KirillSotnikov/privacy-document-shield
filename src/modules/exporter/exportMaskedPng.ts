/**
 * Export pipeline (browser), PNG output for single-page documents:
 * sanitize → encode a fresh PNG → validate the bytes.
 * The caller may offer the bytes for download ONLY if `passed` is true.
 *
 * Same M6 sanitizer as the PDF path (opaque black pixels burned into a copy of
 * the page raster). M7 writes a new PNG containing only IHDR/IDAT/IEND; M8 runs
 * the byte-level allowlist + exact mask-pixel check (pngStructure.ts) and an
 * independent re-decode with the browser's image decoder (decodeCheck.ts).
 * Multi-page documents are exported as PDF only (one PNG holds one page).
 */
import type { Mask, PixelBox } from '../../types/contracts';
import type { LoadedDocument } from '../session/documentLoader';
import { normalizedToPixelRect } from '../renderer/geometry';
import { applyMasksRgba, rgbaToRgb } from '../sanitizer/sanitize';
import { decodeCheck } from '../validator/decodeCheck';
import { validatePngStructureAndPixels, type ExpectedImage } from '../validator/pngStructure';
import { deflate, inflate } from './codec';
import { buildPng, rgbToScanlines } from './pngEncoder';
import { ExportCancelledError, type ExportFault, type ExportResult, type ExportStage } from './exportMaskedPdf';
import { SafeError } from '../intake/errors';

/** Number of mandatory checks for a PNG export (structure, mask-pixels, decoded-pixels). */
export const PNG_CHECK_COUNT = 3;

export async function exportMaskedPng(
  doc: LoadedDocument,
  masks: readonly Mask[],
  opts: {
    onStage(stage: ExportStage, detail?: { page: number; pageCount: number }): void;
    isCancelled(): boolean;
    /** TEST BUILDS ONLY (see testFaults.ts). Always undefined in the production bundle. */
    fault?: ExportFault;
  },
): Promise<ExportResult> {
  if (doc.pageCount !== 1) throw new SafeError('render-failed');
  if (masks.length === 0 || masks.some((m) => m.pageIndex !== 0)) throw new SafeError('render-failed');
  const check = () => {
    if (opts.isCancelled()) throw new ExportCancelledError();
  };

  opts.onStage('applying', { page: 1, pageCount: 1 });
  let rgb: Uint8Array;
  let expected: ExpectedImage;
  const page = await doc.getPage(0);
  try {
    check();
    const ctx = page.canvas.getContext('2d');
    if (!ctx) throw new SafeError('render-failed');
    const rgba = ctx.getImageData(0, 0, page.widthPx, page.heightPx).data;
    const rects: PixelBox[] = masks.map((m) => normalizedToPixelRect(m.region, page.widthPx, page.heightPx));
    // Fault injection (test builds only): the expectations keep every rect, so the validator must catch it.
    const burned = opts.fault === 'skip-first-mask' ? rects.slice(1) : rects;
    rgb = rgbaToRgb(applyMasksRgba(rgba, page.widthPx, page.heightPx, burned), page.widthPx, page.heightPx);
    expected = { widthPx: page.widthPx, heightPx: page.heightPx, maskRects: rects };
  } finally {
    doc.releasePage(page);
  }
  check();

  opts.onStage('encoding');
  const bytes = buildPng(expected.widthPx, expected.heightPx, await deflate(rgbToScanlines(rgb, expected.widthPx, expected.heightPx)));
  check();

  opts.onStage('verifying');
  const checks = await validatePngStructureAndPixels(bytes, expected, inflate);
  check();
  checks.push(await decodeCheck(bytes, expected));
  check();

  return {
    bytes,
    checks,
    passed: checks.length === PNG_CHECK_COUNT && checks.every((c) => c.passed),
    pageCount: 1,
    maskCount: masks.length,
  };
}
