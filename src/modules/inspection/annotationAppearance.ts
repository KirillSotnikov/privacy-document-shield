/**
 * Visible annotation and form-field appearances (release 0.2.0-rc.2).
 *
 * PDF annotations (FreeText comments, stamps, ink, …) and form widgets can draw
 * an *appearance* on the page. The renderer draws those appearances into the
 * page raster exactly as most PDF viewers show them, and that one raster feeds
 * the preview, OCR detection and the export. So a visible appearance is
 * scanned like printed text and remains visible in the export unless the user
 * redacts it. The annotation and form *objects* (comment text that is not
 * drawn, field names, actions, scripts) are never carried into the export,
 * because the export is rebuilt from page images.
 *
 * Policy: keep the rendering unchanged, but find every area where annotations
 * change the page pixels and make the user decide about each area before export:
 * either redact it (one click adds manual redactions) or confirm that it stays
 * visible. If the areas cannot be determined, export is blocked (fail closed).
 *
 * The areas are found by comparing two renders of the same page at the export
 * resolution: with annotations (as displayed and exported) and without them.
 * Every changed pixel is attributed to the annotation rectangles that contain
 * it. Changed pixels outside every rectangle are reported as an extra
 * "unattributed" area, so nothing drawn by an annotation goes unreported.
 *
 * Only geometry and annotation types are kept; no annotation text is read here.
 */
import type { NormalizedRect, PixelBox } from '../../types/contracts';

export type AppearanceKind = 'form-field' | 'annotation' | 'unattributed';

export interface AnnotationBox {
  kind: Exclude<AppearanceKind, 'unattributed'>;
  /** PDF subtype, e.g. 'FreeText', 'Stamp', or 'Widget' for form fields. */
  subtype: string;
  /** Form field type for widgets ('Tx', 'Btn', 'Ch', 'Sig'), if known. */
  fieldType?: string;
  /** Annotation rectangle in raster pixels (may be partly or fully off-page). */
  box: PixelBox;
}

export interface AppearanceRegion {
  id: string;
  pageIndex: number;
  kind: AppearanceKind;
  subtype: string;
  fieldType?: string;
  /** Area to redact, in normalised page coordinates (always inside the page). */
  region: NormalizedRect;
  changedPixels: number;
}

export interface PageAppearanceResult {
  pageIndex: number;
  /** Display-intent annotations on the page (popups excluded). */
  annotations: number;
  /** Annotations that draw nothing visible (hidden flags, empty or off-page appearances). */
  notVisible: number;
  regions: AppearanceRegion[];
}

/** A pixel counts as changed when |ΔR|+|ΔG|+|ΔB| exceeds this value (anti-aliasing tolerance). */
export const DIFF_THRESHOLD = 48;
/** An area is visible when at least this many of its pixels changed. */
export const MIN_CHANGED_PIXELS = 4;
/** Padding added around each area, in raster pixels. */
export const REGION_PAD_PX = 2;

const clampBox = (b: PixelBox, w: number, h: number, pad: number): PixelBox | null => {
  const x0 = Math.max(0, Math.floor(Math.min(b.x0, b.x1)) - pad);
  const y0 = Math.max(0, Math.floor(Math.min(b.y0, b.y1)) - pad);
  const x1 = Math.min(w, Math.ceil(Math.max(b.x0, b.x1)) + pad);
  const y1 = Math.min(h, Math.ceil(Math.max(b.y0, b.y1)) + pad);
  if (![x0, y0, x1, y1].every(Number.isFinite) || x1 <= x0 || y1 <= y0) return null;
  return { x0, y0, x1, y1 };
};

const normalise = (b: PixelBox, w: number, h: number): NormalizedRect => ({
  x: b.x0 / w,
  y: b.y0 / h,
  w: (b.x1 - b.x0) / w,
  h: (b.y1 - b.y0) / h,
});

/**
 * Compare a page rendered with annotations (`withAnnotations`) against the same
 * page rendered without them (RGBA buffers of identical size) and return the
 * visible appearance areas.
 */
export function findAppearanceRegions(
  pageIndex: number,
  withAnnotations: Uint8ClampedArray,
  withoutAnnotations: Uint8ClampedArray,
  width: number,
  height: number,
  boxes: readonly AnnotationBox[],
): { regions: AppearanceRegion[]; notVisible: number } {
  if (width < 1 || height < 1 || withAnnotations.length !== width * height * 4 || withoutAnnotations.length !== withAnnotations.length) {
    throw new Error('appearance buffers do not match the page size');
  }
  const clamped = boxes.map((b) => clampBox(b.box, width, height, REGION_PAD_PX));
  const counts = new Array<number>(boxes.length).fill(0);
  const extents = boxes.map(() => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }));
  const stray = { n: 0, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const d =
        Math.abs(withAnnotations[i]! - withoutAnnotations[i]!) +
        Math.abs(withAnnotations[i + 1]! - withoutAnnotations[i + 1]!) +
        Math.abs(withAnnotations[i + 2]! - withoutAnnotations[i + 2]!);
      if (d <= DIFF_THRESHOLD) continue;
      let attributed = false;
      for (let k = 0; k < clamped.length; k++) {
        const c = clamped[k];
        if (!c || x < c.x0 || x >= c.x1 || y < c.y0 || y >= c.y1) continue;
        attributed = true;
        counts[k]!++;
        const e = extents[k]!;
        if (x < e.x0) e.x0 = x;
        if (y < e.y0) e.y0 = y;
        if (x + 1 > e.x1) e.x1 = x + 1;
        if (y + 1 > e.y1) e.y1 = y + 1;
      }
      if (!attributed) {
        stray.n++;
        if (x < stray.x0) stray.x0 = x;
        if (y < stray.y0) stray.y0 = y;
        if (x + 1 > stray.x1) stray.x1 = x + 1;
        if (y + 1 > stray.y1) stray.y1 = y + 1;
      }
    }
  }

  const regions: AppearanceRegion[] = [];
  let notVisible = 0;
  boxes.forEach((b, k) => {
    const c = clamped[k];
    if (!c || counts[k]! < MIN_CHANGED_PIXELS) {
      notVisible++;
      return;
    }
    regions.push({
      id: `appearance-p${pageIndex}-${k}`,
      pageIndex,
      kind: b.kind,
      subtype: b.subtype,
      ...(b.fieldType ? { fieldType: b.fieldType } : {}),
      // The whole annotation rectangle (on-page part), so borders and backgrounds are covered too.
      region: normalise(c, width, height),
      changedPixels: counts[k]!,
    });
  });
  if (stray.n >= MIN_CHANGED_PIXELS) {
    const c = clampBox(stray, width, height, REGION_PAD_PX)!;
    regions.push({ id: `appearance-p${pageIndex}-other`, pageIndex, kind: 'unattributed', subtype: 'Other', region: normalise(c, width, height), changedPixels: stray.n });
  }
  return { regions, notVisible };
}

/* ------------------------------------------------------------------------ */
/* Review gate                                                              */
/* ------------------------------------------------------------------------ */

export type AppearanceScan =
  /** Images: no annotations exist. */
  | { status: 'not-applicable' }
  | { status: 'pending'; checked: number; total: number }
  | { status: 'failed'; pages: number[] }
  | { status: 'done'; annotations: number; notVisible: number; regions: AppearanceRegion[] };

/** Tolerance for "a redaction covers this area" in normalised units (≈1 px at 1530 px). */
const COVER_TOLERANCE = 0.001;

export interface MaskLike {
  pageIndex: number;
  region: NormalizedRect;
}

const covers = (m: MaskLike, r: AppearanceRegion) =>
  m.pageIndex === r.pageIndex &&
  m.region.x <= r.region.x + COVER_TOLERANCE &&
  m.region.y <= r.region.y + COVER_TOLERANCE &&
  m.region.x + m.region.w >= r.region.x + r.region.w - COVER_TOLERANCE &&
  m.region.y + m.region.h >= r.region.y + r.region.h - COVER_TOLERANCE;

/**
 * Areas not fully covered by one selected redaction. Conservative: an area
 * covered only by several overlapping redactions still counts as uncovered.
 */
export function uncoveredRegions(scan: AppearanceScan, masks: readonly MaskLike[]): AppearanceRegion[] {
  if (scan.status !== 'done') return [];
  return scan.regions.filter((r) => !masks.some((m) => covers(m, r)));
}

/** Identity of the uncovered set; a confirmation is only valid for exactly this set. */
export const acknowledgementKey = (uncovered: readonly AppearanceRegion[]): string => uncovered.map((r) => r.id).join('|');

export interface AppearanceGate {
  available: boolean;
  reason: string;
  /** The user must confirm that the uncovered areas stay visible. */
  needsAcknowledgement: boolean;
}

export function appearanceGate(scan: AppearanceScan, uncovered: readonly AppearanceRegion[], acknowledgedKey: string | null): AppearanceGate {
  switch (scan.status) {
    case 'not-applicable':
      return { available: true, reason: '', needsAcknowledgement: false };
    case 'pending':
      return { available: false, reason: 'Checking annotations and form fields…', needsAcknowledgement: false };
    case 'failed':
      return {
        available: false,
        reason: `Annotations and form fields on ${scan.pages.length === 1 ? 'page' : 'pages'} ${scan.pages.map((p) => p + 1).join(', ')} could not be checked, so this document cannot be exported.`,
        needsAcknowledgement: false,
      };
    case 'done': {
      if (uncovered.length === 0) return { available: true, reason: '', needsAcknowledgement: false };
      const ok = acknowledgedKey === acknowledgementKey(uncovered);
      return {
        available: ok,
        reason: ok ? '' : 'Redact the visible annotation and form areas, or confirm that they stay visible.',
        needsAcknowledgement: true,
      };
    }
  }
}

/** Short user-facing name of an area. */
export function appearanceLabel(r: Pick<AppearanceRegion, 'kind' | 'subtype' | 'fieldType'>): string {
  if (r.kind === 'unattributed') return 'Other annotation drawing';
  if (r.kind === 'form-field') {
    const t: Record<string, string> = { Tx: 'Text field', Btn: 'Button or checkbox', Ch: 'Choice field', Sig: 'Signature field' };
    return `Form field${r.fieldType && t[r.fieldType] ? ` (${t[r.fieldType]!.toLowerCase()})` : ''}`;
  }
  const names: Record<string, string> = {
    FreeText: 'Text box comment',
    Text: 'Comment icon',
    Stamp: 'Stamp',
    Ink: 'Freehand drawing',
    Highlight: 'Highlight',
    Underline: 'Underline',
    StrikeOut: 'Strike-through',
    Squiggly: 'Squiggly underline',
    Square: 'Rectangle',
    Circle: 'Circle',
    Line: 'Line',
    Polygon: 'Polygon',
    PolyLine: 'Polyline',
    Caret: 'Caret',
    Link: 'Link border',
    FileAttachment: 'Attachment icon',
    Sound: 'Sound icon',
    Redact: 'Unapplied redaction mark',
    Watermark: 'Watermark',
  };
  return names[r.subtype] ?? `${r.subtype} annotation`;
}
