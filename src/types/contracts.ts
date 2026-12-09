/**
 * Typed contracts shared between PDS modules (spec §3).
 *
 * Coordinate conventions
 * - Page indexes are ZERO-BASED (`pageIndex: 0` is the first page). The UI shows
 *   one-based labels ("Page 1 of 2").
 * - `PixelBox` is in source raster pixels of the rendered page (top-left origin,
 *   x0/y0 inclusive, x1/y1 exclusive), i.e. the same pixel space OCR ran on.
 * - `NormalizedRect` is top-left x/y/w/h in [0, 1] relative to the rendered page
 *   width/height. All UI overlays and masks are stored in this form so they are
 *   independent of display size, zoom and device pixel ratio.
 */
import type { EntityType } from '../modules/detection/catalog';

export interface PixelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type DocumentKind = 'png' | 'jpeg' | 'pdf';

export interface RenderedPage {
  pageIndex: number;
  /** Width/height of the raster the preview shows and OCR receives. */
  widthPx: number;
  heightPx: number;
  orientation: 'portrait' | 'landscape' | 'square';
  /**
   * Physical page size in PDF points (1/72 inch), used for the exported PDF.
   * PDF input: the source page size. Images: assumed 180 DPI (2.5 px per point).
   */
  widthPt: number;
  heightPt: number;
  /** Raster used for preview and as OCR input. Owned by the session; released on reset. */
  canvas: HTMLCanvasElement;
}

/** One recognised OCR word with its geometry (raw text is transient, never logged). */
export interface OcrWord {
  id: string;
  pageIndex: number;
  lineId: string;
  text: string;
  bbox: PixelBox;
  /** Tesseract word confidence, 0–100. This is OCR confidence, not detection certainty. */
  confidence: number;
}

export interface OcrLine {
  id: string;
  pageIndex: number;
  bbox: PixelBox;
  wordIds: string[];
}

export interface OcrPageResult {
  pageIndex: number;
  widthPx: number;
  heightPx: number;
  words: OcrWord[];
  lines: OcrLine[];
  /** Mean word confidence 0–100, or null if no words. */
  meanConfidence: number | null;
  durationMs: number;
}

/**
 * Baseline detector (method A, pre-engine) — kept unchanged for comparison in
 * the benchmark. The application uses the engine's `Candidate` below.
 */
export type BaselineCategory = 'email' | 'phone' | 'date';

export interface BaselineCandidate {
  id: string;
  category: BaselineCategory;
  pageIndex: number;
  /** Union of the matched words' boxes, normalised to the page. */
  region: NormalizedRect;
  pixelBox: PixelBox;
  /** OCR words covered by this match (multi-token matches list several). */
  spanIds: string[];
  /** Matched text as reconstructed from OCR. Displayed locally only. */
  text: string;
  /** Lowest OCR confidence among covered words (0–100). */
  minOcrConfidence: number;
  /**
   * Rule that produced the match (e.g. "phone:nanp-formatted"). Detection here
   * is deterministic pattern matching; there is no probabilistic certainty.
   */
  rule: string;
}

export type MaskSource = 'candidate' | 'manual';

export interface Mask {
  id: string;
  pageIndex: number;
  region: NormalizedRect;
  source: MaskSource;
  /** Candidate id when created from a suggestion. */
  candidateId?: string;
  entityType?: EntityType;
}

/** Detection-engine candidate (see src/modules/detection/types.ts). */
export type { Candidate } from '../modules/detection/types';
