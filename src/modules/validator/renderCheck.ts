/**
 * M8 Output validator (browser): render each exported page with PDF.js at the
 * original raster size and confirm that the interior of every approved mask
 * region is black in what a PDF viewer actually displays.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { ExpectedPage, ValidationCheck } from './structure';
import { createPageCanvas, releaseCanvas } from '../renderer/image';

/** Edge pixels may be blended by resampling, so the check ignores a 2 px border. */
const INSET_PX = 2;
/** Max channel value accepted as black after rendering. */
const BLACK_MAX = 24;

export async function renderCheck(doc: PDFDocumentProxy, expected: readonly ExpectedPage[]): Promise<ValidationCheck> {
  let checked = 0;
  let bad = 0;
  let rects = 0;
  for (let i = 0; i < expected.length; i++) {
    const exp = expected[i]!;
    if (exp.maskRects.length === 0) continue;
    const page = await doc.getPage(i + 1);
    const canvas = createPageCanvas();
    try {
      const viewport = page.getViewport({ scale: exp.widthPx / exp.widthPt });
      canvas.width = exp.widthPx;
      canvas.height = exp.heightPx;
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!;
      await page.render({ canvas, canvasContext: ctx, viewport, background: '#ffffff' }).promise;
      for (const r of exp.maskRects) {
        const x0 = r.x0 + INSET_PX, y0 = r.y0 + INSET_PX, x1 = r.x1 - INSET_PX, y1 = r.y1 - INSET_PX;
        if (x1 <= x0 || y1 <= y0) continue; // too small to sample; covered by the exact pixel check
        rects++;
        const d = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
        for (let k = 0; k < d.length; k += 4) {
          checked++;
          if (d[k]! > BLACK_MAX || d[k + 1]! > BLACK_MAX || d[k + 2]! > BLACK_MAX) bad++;
        }
      }
    } finally {
      releaseCanvas(canvas);
      page.cleanup();
    }
  }
  return {
    id: 'rendered-pixels',
    label: 'Re-rendered with PDF.js: masked regions display as black',
    passed: bad === 0 && rects > 0,
    detail: `${rects} region(s), ${checked} rendered pixels checked, ${bad} not black`,
  };
}
