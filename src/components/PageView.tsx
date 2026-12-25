import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LoadedDocument, PageSize } from '../modules/session/documentLoader';
import type { PageScanState } from '../modules/session/processing';
import type { Redaction } from '../modules/review/review';
import { releaseCanvas } from '../modules/renderer/image';
import { appearanceLabel, type AppearanceRegion } from '../modules/inspection/annotationAppearance';
import { RedactionLayer, type RedactionHandlers, type Tool, type ViewMode } from './RedactionLayer';
import { pageStatusLabel } from './labels';
import { IconAlert, IconSpinner } from './icons';

/** Upper bound for one preview raster (pixels), independent of zoom. */
export const PREVIEW_MAX_PIXELS = 4_000_000;
/** Preview widths are rounded up to this step so small zoom changes don't re-render. */
const WIDTH_STEP = 128;

/**
 * One page in the continuous viewer. Renders a display-resolution copy of the
 * page only while it is near the viewport, re-renders when zoom needs more
 * detail, and releases the raster when it scrolls away or unmounts. The
 * redaction overlay is positioned in normalised page coordinates.
 */
export const PageView = memo(function PageView(
  props: {
    doc: LoadedDocument;
    pageIndex: number;
    size: PageSize;
    /** CSS pixels per PDF point. */
    scale: number;
    scrollRoot: HTMLElement | null;
    scan: PageScanState | undefined;
    redactions: Redaction[];
    activeId: string | null;
    tool: Tool;
    viewMode: ViewMode;
    appearanceRegions: AppearanceRegion[];
  } & RedactionHandlers,
) {
  const { doc, pageIndex, size } = props;
  const pageRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const mounted = useRef<HTMLCanvasElement | null>(null);
  const [near, setNear] = useState(false);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [renderError, setRenderError] = useState(false);

  const cssW = Math.max(1, Math.round(size.widthPt * props.scale));
  const cssH = Math.max(1, Math.round(size.heightPt * props.scale));
  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  const capW = Math.floor(Math.sqrt(PREVIEW_MAX_PIXELS * (size.widthPx / size.heightPx)));
  const wantW = Math.min(size.widthPx, capW, Math.ceil((cssW * dpr) / WIDTH_STEP) * WIDTH_STEP);

  useEffect(() => {
    const el = pageRef.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => setNear(entries.some((e) => e.isIntersecting)), {
      root: props.scrollRoot,
      rootMargin: '800px 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, [props.scrollRoot]);

  // Render (or re-render at a better resolution) while near the viewport.
  const currentWidth = canvas?.width ?? 0;
  useEffect(() => {
    if (!near) return;
    if (currentWidth > 0 && currentWidth >= wantW * 0.85 && currentWidth <= wantW * 2) return;
    let cancelled = false;
    const timer = setTimeout(
      async () => {
        try {
          const c = await doc.renderPreview(pageIndex, wantW);
          if (cancelled) return releaseCanvas(c);
          setRenderError(false);
          setCanvas(c);
        } catch {
          if (!cancelled) setRenderError(true);
        }
      },
      currentWidth > 0 ? 180 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [near, wantW, currentWidth, doc, pageIndex]);

  // Far from the viewport: drop the raster (it is re-rendered on demand).
  useEffect(() => {
    if (!near && canvas) setCanvas(null);
  }, [near, canvas]);

  // Attach the new raster, then release the one it replaces.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const prev = mounted.current;
    if (canvas) host.replaceChildren(canvas);
    else host.replaceChildren();
    mounted.current = canvas;
    if (prev && prev !== canvas) releaseCanvas(prev);
  }, [canvas]);
  useEffect(
    () => () => {
      releaseCanvas(mounted.current);
      mounted.current = null;
    },
    [],
  );

  const scan = props.scan;
  const editable = true;
  return (
    <section
      className="page-block"
      data-testid="page-view"
      data-page={pageIndex}
      data-rendered={String(!!canvas)}
      aria-label={`Page ${pageIndex + 1}`}
    >
      <div className="page-label">
        <span>Page {pageIndex + 1}</span>
        {scan && scan.status !== 'done' && (
          <span className={`page-badge status-${scan.status}`} data-testid="page-status-badge">
            {scan.status === 'scanning' ? <IconSpinner size={13} /> : scan.status !== 'queued' ? <IconAlert size={13} /> : null}
            {pageStatusLabel(scan)}
          </span>
        )}
      </div>
      <div
        ref={pageRef}
        className="page-surface"
        data-testid="page-surface"
        data-page={pageIndex}
        style={{ width: `${cssW}px`, height: `${cssH}px` }}
      >
        <div ref={hostRef} className="page-raster" aria-hidden="true" />
        {!canvas && (
          <div className="page-placeholder" aria-hidden="true">
            {renderError ? 'This page could not be displayed.' : <IconSpinner size={22} />}
          </div>
        )}
        {props.viewMode === 'review' &&
          props.appearanceRegions
            .filter((r) => r.pageIndex === pageIndex)
            .map((r) => (
              <div
                key={r.id}
                className="appearance-outline"
                data-testid="appearance-outline"
                data-kind={r.kind}
                title={`${appearanceLabel(r)}: drawn on the page`}
                aria-hidden="true"
                style={{
                  left: `${r.region.x * 100}%`,
                  top: `${r.region.y * 100}%`,
                  width: `${r.region.w * 100}%`,
                  height: `${r.region.h * 100}%`,
                }}
              />
            ))}
        <RedactionLayer
          pageIndex={pageIndex}
          redactions={props.redactions}
          activeId={props.activeId}
          tool={props.tool}
          viewMode={props.viewMode}
          editable={editable}
          onActivate={props.onActivate}
          onUpdate={props.onUpdate}
          onAddManual={props.onAddManual}
          onSetSelected={props.onSetSelected}
          onRemove={props.onRemove}
        />
      </div>
    </section>
  );
});
