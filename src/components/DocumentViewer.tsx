import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LoadedDocument, PageSize } from '../modules/session/documentLoader';
import type { ProcessingState } from '../modules/session/processing';
import type { Redaction } from '../modules/review/review';
import type { NormalizedRect } from '../types/contracts';
import { PageView } from './PageView';
import type { AppearanceRegion } from '../modules/inspection/annotationAppearance';
import type { RedactionHandlers, Tool, ViewMode } from './RedactionLayer';
import {
  IconEye,
  IconFitPage,
  IconFitWidth,
  IconPointer,
  IconRedact,
  IconRedo,
  IconUndo,
  IconZoomIn,
  IconZoomOut,
} from './icons';

/** 100 % = actual size: 96 CSS px per 72 pt inch. */
export const ACTUAL_SIZE_SCALE = 96 / 72;
export const ZOOM_STEPS = [25, 33, 50, 67, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400];
const MIN_PCT = ZOOM_STEPS[0]!;
const MAX_PCT = ZOOM_STEPS[ZOOM_STEPS.length - 1]!;
const PAD = 24;
const LABEL_H = 28;

/** auto = fit width, but never above AUTO_MAX_PCT (keeps single pages readable on wide screens). */
export type ZoomMode = 'auto' | 'fit-width' | 'fit-page' | 'custom';
export const AUTO_MAX_PCT = 125;

export interface NavRequest {
  pageIndex: number;
  region?: NormalizedRect;
  nonce: number;
}

const clampPct = (p: number) => Math.min(MAX_PCT, Math.max(MIN_PCT, p));

export function DocumentViewer(
  props: {
    doc: LoadedDocument;
    pageSizes: PageSize[];
    processing: ProcessingState;
    redactions: Redaction[];
    activeId: string | null;
    tool: Tool;
    viewMode: ViewMode;
    canUndo: boolean;
    canRedo: boolean;
    nav: NavRequest | null;
    onToolChange(t: Tool): void;
    onViewModeChange(m: ViewMode): void;
    onUndo(): void;
    onRedo(): void;
    onCurrentPage(i: number): void;
    /** Visible annotation/form areas (outlined in review mode). */
    appearanceRegions: AppearanceRegion[];
  } & RedactionHandlers,
) {
  const { pageSizes } = props;
  const scrollRef = useRef<HTMLDivElement>(null);
  /** Same element as scrollRef, as state: PageViews need it as their IntersectionObserver root. */
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState<{ mode: ZoomMode; pct: number }>({ mode: 'auto', pct: 100 });
  const [current, setCurrent] = useState(0);
  const anchor = useRef<{ page: number; frac: number } | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    setScrollRoot(el);
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const maxWpt = Math.max(...pageSizes.map((s) => s.widthPt));
  const maxHpt = Math.max(...pageSizes.map((s) => s.heightPt));
  const fitWidthPct = box.w > 0 ? ((box.w - 2 * PAD) / maxWpt / ACTUAL_SIZE_SCALE) * 100 : 100;
  const fitPagePct =
    box.h > 0 ? Math.min(fitWidthPct, ((box.h - 2 * PAD - LABEL_H) / maxHpt / ACTUAL_SIZE_SCALE) * 100) : fitWidthPct;
  const pct = clampPct(
    zoom.mode === 'auto'
      ? Math.min(AUTO_MAX_PCT, fitWidthPct)
      : zoom.mode === 'fit-width'
        ? fitWidthPct
        : zoom.mode === 'fit-page'
          ? fitPagePct
          : zoom.pct,
  );
  const scale = (pct / 100) * ACTUAL_SIZE_SCALE;

  const pageEl = useCallback(
    (i: number) =>
      scrollRef.current?.querySelector<HTMLElement>(`[data-testid="page-view"][data-page="${i}"]`) ?? null,
    [],
  );

  // Track the current page and the scroll anchor (page + fraction at the viewport centre).
  const onScroll = useCallback(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;
    const probe = scrollEl.scrollTop + scrollEl.clientHeight * 0.35;
    const centre = scrollEl.scrollTop + scrollEl.clientHeight / 2;
    let cur = 0;
    for (let i = 0; i < pageSizes.length; i++) {
      const el = pageEl(i);
      if (el && el.offsetTop <= probe) cur = i;
    }
    for (let i = 0; i < pageSizes.length; i++) {
      const el = pageEl(i);
      if (el && el.offsetTop <= centre && el.offsetTop + el.offsetHeight > centre) {
        anchor.current = { page: i, frac: (centre - el.offsetTop) / el.offsetHeight };
      }
    }
    setCurrent((prev) => (prev === cur ? prev : cur));
  }, [pageEl, pageSizes.length]);

  useEffect(() => props.onCurrentPage(current), [current, props.onCurrentPage]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the same document position under the viewport centre when the scale changes.
  // (Setting scrollTop fires a scroll event, which updates the current page.)
  const lastScale = useRef(scale);
  useLayoutEffect(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl || lastScale.current === scale) return;
    lastScale.current = scale;
    const a = anchor.current;
    const el = a ? pageEl(a.page) : null;
    if (a && el) scrollEl.scrollTop = el.offsetTop + a.frac * el.offsetHeight - scrollEl.clientHeight / 2;
  }, [scale, pageEl]);

  // Navigation requests (thumbnails, sidebar items).
  useLayoutEffect(() => {
    const nav = props.nav;
    const scrollEl = scrollRef.current;
    if (!nav || !scrollEl) return;
    const el = pageEl(nav.pageIndex);
    if (!el) return;
    const surface = el.querySelector<HTMLElement>('[data-testid="page-surface"]');
    // Page block and surface share the scroll container as offsetParent.
    const surfaceTop = surface ? surface.offsetTop : el.offsetTop + LABEL_H;
    if (nav.region && surface) {
      const y = surfaceTop + (nav.region.y + nav.region.h / 2) * surface.offsetHeight;
      scrollEl.scrollTop = Math.max(0, y - scrollEl.clientHeight * 0.4);
      const x = surface.offsetLeft + (nav.region.x + nav.region.w / 2) * surface.offsetWidth;
      if (scrollEl.scrollWidth > scrollEl.clientWidth) scrollEl.scrollLeft = Math.max(0, x - scrollEl.clientWidth / 2);
    } else {
      scrollEl.scrollTop = Math.max(0, el.offsetTop - PAD / 2);
    }
  }, [props.nav, pageEl]);

  const byPage = useMemo(() => {
    const m: Redaction[][] = pageSizes.map(() => []);
    for (const r of props.redactions) m[r.pageIndex]?.push(r);
    return m;
  }, [props.redactions, pageSizes]);

  const setPct = (p: number) => setZoom({ mode: 'custom', pct: clampPct(Math.round(p)) });
  const zoomIn = () => setPct(ZOOM_STEPS.find((s) => s > pct + 0.5) ?? MAX_PCT);
  const zoomOut = () => setPct([...ZOOM_STEPS].reverse().find((s) => s < pct - 0.5) ?? MIN_PCT);
  const preview = props.viewMode === 'preview';

  return (
    <div className="viewer">
      <div className="toolbar" role="toolbar" aria-label="Document tools">
        <div className="tool-group" role="group" aria-label="Editing tool">
          <button
            type="button"
            className={`btn btn-tool${props.tool === 'select' ? ' is-on' : ''}`}
            aria-pressed={props.tool === 'select'}
            onClick={() => props.onToolChange('select')}
            disabled={preview}
            title="Select and adjust redactions"
            data-testid="tool-select"
          >
            <IconPointer /> <span className="hide-md">Select</span>
          </button>
          <button
            type="button"
            className={`btn btn-tool${props.tool === 'redact' ? ' is-on' : ''}`}
            aria-pressed={props.tool === 'redact'}
            onClick={() => props.onToolChange(props.tool === 'redact' ? 'select' : 'redact')}
            disabled={preview}
            title="Draw a redaction box on the page (Esc to stop)"
            data-testid="tool-redact"
          >
            <IconRedact /> <span className="hide-md">Add redaction</span>
          </button>
        </div>
        <div className="tool-group" role="group" aria-label="History">
          <button type="button" className="btn btn-icon" onClick={props.onUndo} disabled={!props.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)" data-testid="undo">
            <IconUndo />
          </button>
          <button type="button" className="btn btn-icon" onClick={props.onRedo} disabled={!props.canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)" data-testid="redo">
            <IconRedo />
          </button>
        </div>
        <div className="tool-group segmented" role="group" aria-label="View mode">
          <button
            type="button"
            className={`btn btn-seg${!preview ? ' is-on' : ''}`}
            aria-pressed={!preview}
            onClick={() => props.onViewModeChange('review')}
            title="Show detected regions and selection boundaries"
            data-testid="mode-review"
          >
            Review
          </button>
          <button
            type="button"
            className={`btn btn-seg${preview ? ' is-on' : ''}`}
            aria-pressed={preview}
            onClick={() => props.onViewModeChange('preview')}
            title="Show selected areas as black boxes. Preview only: the file changes when you export."
            data-testid="mode-preview"
          >
            <IconEye size={16} /> <span className="label-wide">Redacted preview</span>
            <span className="label-narrow">Preview</span>
          </button>
        </div>
        <div className="toolbar-spacer" />
        <span className="page-indicator" data-testid="page-indicator" aria-live="off">
          Page {current + 1} of {pageSizes.length}
        </span>
        <div className="tool-group" role="group" aria-label="Zoom">
          <button type="button" className="btn btn-icon" onClick={zoomOut} disabled={pct <= MIN_PCT} aria-label="Zoom out" title="Zoom out" data-testid="zoom-out">
            <IconZoomOut />
          </button>
          <button
            type="button"
            className="btn btn-zoom"
            onClick={() => setZoom({ mode: 'custom', pct: 100 })}
            title="Reset zoom to 100 %"
            aria-label={`Zoom ${Math.round(pct)} percent. Reset to 100 percent`}
            data-testid="zoom-reset"
          >
            <span data-testid="zoom-level">{Math.round(pct)}%</span>
          </button>
          <button type="button" className="btn btn-icon" onClick={zoomIn} disabled={pct >= MAX_PCT} aria-label="Zoom in" title="Zoom in" data-testid="zoom-in">
            <IconZoomIn />
          </button>
          <button
            type="button"
            className={`btn btn-icon${zoom.mode === 'fit-width' ? ' is-on' : ''}`}
            onClick={() => setZoom((z) => ({ ...z, mode: 'fit-width' }))}
            aria-label="Fit width"
            aria-pressed={zoom.mode === 'fit-width'}
            title="Fit width"
            data-testid="fit-width"
          >
            <IconFitWidth />
          </button>
          <button
            type="button"
            className={`btn btn-icon${zoom.mode === 'fit-page' ? ' is-on' : ''}`}
            onClick={() => setZoom((z) => ({ ...z, mode: 'fit-page' }))}
            aria-label="Fit page"
            aria-pressed={zoom.mode === 'fit-page'}
            title="Fit page"
            data-testid="fit-page"
          >
            <IconFitPage />
          </button>
        </div>
      </div>

      {preview && (
        <div className="viewer-banner" role="note" data-testid="preview-banner">
          <IconEye size={16} /> Redacted preview: selected areas are shown in black. This is a preview only — the
          exported file is created when you choose Export &amp; Download.
        </div>
      )}
      {!preview && props.tool === 'redact' && (
        <div className="viewer-banner is-accent" role="note" data-testid="redact-banner">
          <IconRedact size={16} /> Drag on a page to cover an area. Press Esc or choose Select when you are done.
        </div>
      )}

      <div className="viewer-scroll" ref={scrollRef} onScroll={onScroll} data-testid="viewer-scroll" tabIndex={-1}>
        <div className="viewer-pages" style={{ padding: `${PAD}px` }}>
          {pageSizes.map((size, i) => (
            <PageView
              key={i}
              doc={props.doc}
              pageIndex={i}
              size={size}
              scale={scale}
              scrollRoot={scrollRoot}
              scan={props.processing.pages[i]}
              redactions={byPage[i]!}
              activeId={props.activeId}
              tool={props.tool}
              viewMode={props.viewMode}
              onActivate={props.onActivate}
              onUpdate={props.onUpdate}
              onAddManual={props.onAddManual}
              onSetSelected={props.onSetSelected}
              onRemove={props.onRemove}
              appearanceRegions={props.appearanceRegions}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
