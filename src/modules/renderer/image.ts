/**
 * M2 Renderer — PNG/JPEG. Decodes with the browser's image decoder
 * (createImageBitmap, EXIF orientation applied) into a canvas. The same canvas
 * is shown in the preview and handed to OCR, so OCR boxes and the preview share
 * one pixel space.
 */
import type { DocumentKind, RenderedPage } from '../../types/contracts';
import { SafeError } from '../intake/errors';
import { checkImageDimensions } from '../intake/intake';
import type { ResourceLimits } from '../intake/limits';
import type { Dimensions } from '../intake/signature';
import { orientationOf } from './geometry';

/** Images carry no reliable physical size; exported pages assume 180 DPI (2.5 px per point). */
export const IMAGE_PX_PER_PT = 2.5;

export async function decodeImage(
  bytes: Uint8Array,
  kind: Exclude<DocumentKind, 'pdf'>,
  header: Dimensions,
  limits: ResourceLimits,
): Promise<RenderedPage> {
  const blob = new Blob([bytes as BlobPart], { type: kind === 'png' ? 'image/png' : 'image/jpeg' });
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    throw new SafeError('corrupt-file');
  }
  try {
    const { width, height } = bitmap;
    // Decoded size must agree with the header (allowing an EXIF 90° swap).
    const matches =
      (width === header.width && height === header.height) ||
      (width === header.height && height === header.width);
    if (!matches) throw new SafeError('corrupt-file');
    checkImageDimensions({ width, height }, limits);

    const canvas = createPageCanvas();
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new SafeError('render-failed');
    ctx.fillStyle = '#ffffff'; // flatten transparency onto white for OCR
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0);
    return {
      pageIndex: 0,
      widthPx: width,
      heightPx: height,
      orientation: orientationOf(width, height),
      widthPt: width / IMAGE_PX_PER_PT,
      heightPt: height / IMAGE_PX_PER_PT,
      canvas,
    };
  } finally {
    bitmap.close();
  }
}

/** Best-effort release of a page raster (browsers free the backing store when size is 0). */
export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

/** Page raster element used for both preview and OCR input. */
export function createPageCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.className = 'page-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  return canvas;
}
