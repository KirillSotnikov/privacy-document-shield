/**
 * Configurable demo resource limits (spec §4.1). These are engineering
 * guard-rails for a prototype, NOT benchmark results, and they do not make the
 * app safe against every hostile file.
 */
export interface ResourceLimits {
  /** Maximum encoded input size in bytes. */
  maxFileBytes: number;
  /** Maximum number of PDF pages accepted. */
  maxPdfPages: number;
  /** Maximum raster pixels for one rendered page (width × height). */
  maxPagePixels: number;
  /** Maximum raster pixels retained at once across all rendered pages. */
  maxAggregatePixels: number;
  /** Maximum width or height in pixels of any rendered page. */
  maxPageDimension: number;
  /** OCR deadline per page in milliseconds. */
  ocrTimeoutMs: number;
  /** Preferred PDF render scale (2.5 ≈ 180 DPI for a US Letter page). */
  pdfTargetScale: number;
}

export const DEFAULT_LIMITS: Readonly<ResourceLimits> = Object.freeze({
  maxFileBytes: 20 * 1024 * 1024,
  maxPdfPages: 10,
  maxPagePixels: 12_000_000,
  maxAggregatePixels: 24_000_000,
  maxPageDimension: 10_000,
  ocrTimeoutMs: 60_000,
  pdfTargetScale: 2.5,
});
