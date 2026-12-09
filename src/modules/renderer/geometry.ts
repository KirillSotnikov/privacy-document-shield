/**
 * Geometry: mapping between OCR pixel boxes, normalised page rectangles and
 * CSS overlay positions. Pure and unit-tested; any invalid input throws instead
 * of producing a silently wrong highlight.
 */
import type { NormalizedRect, PixelBox } from '../../types/contracts';

const isNum = (v: number) => typeof v === 'number' && Number.isFinite(v);

export function assertValidPageSize(widthPx: number, heightPx: number): void {
  if (!isNum(widthPx) || !isNum(heightPx) || widthPx <= 0 || heightPx <= 0) {
    throw new RangeError('Invalid page size');
  }
}

export function isValidPixelBox(b: PixelBox): boolean {
  return isNum(b.x0) && isNum(b.y0) && isNum(b.x1) && isNum(b.y1) && b.x1 > b.x0 && b.y1 > b.y0;
}

/** Smallest box containing all inputs. Throws on empty input or invalid boxes. */
export function unionBoxes(boxes: readonly PixelBox[]): PixelBox {
  if (boxes.length === 0) throw new RangeError('Cannot union zero boxes');
  let { x0, y0, x1, y1 } = boxes[0]!;
  for (const b of boxes) {
    if (!isValidPixelBox(b)) throw new RangeError('Invalid pixel box');
    x0 = Math.min(x0, b.x0);
    y0 = Math.min(y0, b.y0);
    x1 = Math.max(x1, b.x1);
    y1 = Math.max(y1, b.y1);
  }
  return { x0, y0, x1, y1 };
}

/**
 * Pixel box → normalised rect. `padPx` grows the box on every side before it is
 * clamped to the page (conservative: a suggestion covers slightly more rather
 * than less). Boxes entirely outside the page throw.
 */
export function pixelBoxToNormalized(
  box: PixelBox,
  widthPx: number,
  heightPx: number,
  padPx = 0,
): NormalizedRect {
  assertValidPageSize(widthPx, heightPx);
  if (!isValidPixelBox(box) || !isNum(padPx) || padPx < 0) throw new RangeError('Invalid pixel box');
  const x0 = Math.max(0, Math.floor(box.x0 - padPx));
  const y0 = Math.max(0, Math.floor(box.y0 - padPx));
  const x1 = Math.min(widthPx, Math.ceil(box.x1 + padPx));
  const y1 = Math.min(heightPx, Math.ceil(box.y1 + padPx));
  if (x1 <= x0 || y1 <= y0) throw new RangeError('Box lies outside the page');
  return { x: x0 / widthPx, y: y0 / heightPx, w: (x1 - x0) / widthPx, h: (y1 - y0) / heightPx };
}

export function isValidNormalizedRect(r: NormalizedRect): boolean {
  return (
    isNum(r.x) && isNum(r.y) && isNum(r.w) && isNum(r.h) &&
    r.x >= 0 && r.y >= 0 && r.w > 0 && r.h > 0 &&
    r.x + r.w <= 1 + 1e-9 && r.y + r.h <= 1 + 1e-9
  );
}

/** Minimum mask edge as a fraction of the page, so masks never collapse to zero. */
export const MIN_RECT_SIZE = 0.005;

/**
 * Clamp an edited rect into the page. Size is clamped to [MIN_RECT_SIZE, 1],
 * then the position is shifted so the rect stays fully on the page.
 */
export function clampNormalizedRect(r: NormalizedRect): NormalizedRect {
  if (![r.x, r.y, r.w, r.h].every(isNum)) throw new RangeError('Invalid rect');
  const w = Math.min(1, Math.max(MIN_RECT_SIZE, r.w));
  const h = Math.min(1, Math.max(MIN_RECT_SIZE, r.h));
  const x = Math.min(1 - w, Math.max(0, r.x));
  const y = Math.min(1 - h, Math.max(0, r.y));
  return { x, y, w, h };
}

/**
 * Normalised rect → CSS percentages for an overlay layer that exactly covers
 * the displayed page raster (the preview wrapper is sized to the raster's
 * aspect ratio, so there is no letterboxing inside it).
 */
export function normalizedToCssPercent(r: NormalizedRect): {
  left: string;
  top: string;
  width: string;
  height: string;
} {
  if (!isValidNormalizedRect(r)) throw new RangeError('Invalid normalized rect');
  const pct = (v: number) => `${(v * 100).toFixed(4)}%`;
  return { left: pct(r.x), top: pct(r.y), width: pct(r.w), height: pct(r.h) };
}

export function orientationOf(widthPx: number, heightPx: number): 'portrait' | 'landscape' | 'square' {
  return widthPx === heightPx ? 'square' : widthPx > heightPx ? 'landscape' : 'portrait';
}

/**
 * PDF render scale: the preferred scale, reduced so the page fits both the
 * per-page pixel budget and the per-side dimension limit.
 */
export function constrainedPdfScale(
  pageWidthPt: number,
  pageHeightPt: number,
  targetScale: number,
  maxPagePixels: number,
  maxPageDimension: number,
): number {
  assertValidPageSize(pageWidthPt, pageHeightPt);
  const byPixels = Math.sqrt(maxPagePixels / (pageWidthPt * pageHeightPt));
  const byDim = maxPageDimension / Math.max(pageWidthPt, pageHeightPt);
  const scale = Math.min(targetScale, byPixels, byDim);
  // Round down slightly so floor/ceil of the canvas size can never exceed the budget.
  return Math.floor(scale * 1000) / 1000;
}

/**
 * Largest size with the content's aspect ratio that fits inside the available
 * area (CSS object-fit: contain). Used to size the preview wrapper so that the
 * overlay layer covers exactly the displayed raster; any letterboxing is
 * outside the wrapper.
 */
export function fitContain(
  availWidth: number,
  availHeight: number,
  contentWidth: number,
  contentHeight: number,
): { width: number; height: number } {
  assertValidPageSize(contentWidth, contentHeight);
  if (!isNum(availWidth) || !isNum(availHeight) || availWidth <= 0 || availHeight <= 0) {
    return { width: 0, height: 0 };
  }
  const scale = Math.min(availWidth / contentWidth, availHeight / contentHeight);
  return { width: contentWidth * scale, height: contentHeight * scale };
}

/**
 * Normalised rect → integer pixel rect, rounded OUTWARD (floor start, ceil end)
 * and clamped to the page, so a burned-in mask never covers less than the
 * approved region. Shared by the sanitizer and the output validator.
 */
export function normalizedToPixelRect(r: NormalizedRect, widthPx: number, heightPx: number): PixelBox {
  assertValidPageSize(widthPx, heightPx);
  if (!isValidNormalizedRect(r)) throw new RangeError('Invalid normalized rect');
  const x0 = Math.max(0, Math.floor(r.x * widthPx));
  const y0 = Math.max(0, Math.floor(r.y * heightPx));
  const x1 = Math.min(widthPx, Math.ceil((r.x + r.w) * widthPx));
  const y1 = Math.min(heightPx, Math.ceil((r.y + r.h) * heightPx));
  if (x1 <= x0 || y1 <= y0) throw new RangeError('Empty pixel rect');
  return { x0, y0, x1, y1 };
}

export type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

/**
 * Resize a normalised rect by dragging one corner by (dx, dy) (page fractions).
 * The opposite corner stays fixed; edges are clamped to the page and the rect
 * never shrinks below MIN_RECT_SIZE or flips.
 */
export function resizeRect(start: NormalizedRect, corner: ResizeCorner, dx: number, dy: number): NormalizedRect {
  if (![start.x, start.y, start.w, start.h, dx, dy].every(isNum)) throw new RangeError('Invalid resize');
  let left = start.x;
  let top = start.y;
  let right = start.x + start.w;
  let bottom = start.y + start.h;
  if (corner === 'nw' || corner === 'sw') left = Math.min(right - MIN_RECT_SIZE, Math.max(0, left + dx));
  if (corner === 'ne' || corner === 'se') right = Math.max(left + MIN_RECT_SIZE, Math.min(1, right + dx));
  if (corner === 'nw' || corner === 'ne') top = Math.min(bottom - MIN_RECT_SIZE, Math.max(0, top + dy));
  if (corner === 'sw' || corner === 'se') bottom = Math.max(top + MIN_RECT_SIZE, Math.min(1, bottom + dy));
  return clampNormalizedRect({ x: left, y: top, w: right - left, h: bottom - top });
}

/** Rect spanned by two points (page fractions), clamped to the page. */
export function rectFromPoints(ax: number, ay: number, bx: number, by: number): NormalizedRect {
  const c = (v: number) => Math.min(1, Math.max(0, v));
  const x0 = c(Math.min(ax, bx));
  const y0 = c(Math.min(ay, by));
  const x1 = c(Math.max(ax, bx));
  const y1 = c(Math.max(ay, by));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
