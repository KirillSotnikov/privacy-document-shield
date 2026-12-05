import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Candidate, Mask, NormalizedRect, RenderedPage } from '../types/contracts';
import { clampNormalizedRect, fitContain, normalizedToCssPercent } from '../modules/renderer/geometry';
import { CATEGORY_LABEL } from './labels';

interface Props {
  page: RenderedPage;
  candidates: Candidate[];
  masks: Mask[];
  selectedMaskId: string | null;
  onSelectMask(id: string | null): void;
  onUpdateMask(id: string, region: NormalizedRect): void;
  onDeleteMask(id: string): void;
}

/**
 * Shows the actual decoded page raster (the same canvas OCR reads) and overlays
 * suggestion highlights and editor masks in normalised coordinates.
 * The wrapper is sized with fitContain() to the raster's aspect ratio, so the
 * overlay layer covers exactly the displayed image at any size or zoom.
 */
export function DocumentPreview(props: Props) {
  const { page, candidates, masks } = props;
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });

  // Mount the session-owned canvas element (not a copy, no data URL).
  useLayoutEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    host.replaceChildren(page.canvas);
    return () => {
      host.replaceChildren();
    };
  }, [page]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const update = () => {
      // Content box only: the stage's padding must not count as available space.
      const cs = getComputedStyle(stage);
      const availW = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const availH = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      setBox(fitContain(availW, availH, page.widthPx, page.heightPx));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [page]);

  return (
    <div className="preview-stage" ref={stageRef} data-testid="preview-stage">
      <div
        className="page-wrapper"
        data-testid="page-wrapper"
        role="img"
        aria-label={`Document preview, page ${page.pageIndex + 1}, ${page.widthPx} by ${page.heightPx} pixels`}
        style={{ width: `${box.width}px`, height: `${box.height}px` }}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) props.onSelectMask(null);
        }}
      >
        <div className="canvas-host" ref={canvasHostRef} />
        <div className="overlay" aria-hidden={masks.length === 0 ? 'true' : undefined}>
          {candidates.map((c) => (
            <div
              key={c.id}
              className={`candidate-box cat-${c.category}`}
              data-testid="candidate-box"
              data-category={c.category}
              data-page={c.pageIndex}
              title={`${CATEGORY_LABEL[c.category]} suggestion (not a redaction)`}
              style={normalizedToCssPercent(c.region)}
            />
          ))}
          {masks.map((m, i) => (
            <MaskBox
              key={m.id}
              mask={m}
              index={i}
              selected={props.selectedMaskId === m.id}
              wrapperSize={box}
              onSelect={() => props.onSelectMask(m.id)}
              onUpdate={(r) => props.onUpdateMask(m.id, r)}
              onDelete={() => props.onDeleteMask(m.id)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

const KEY_STEP = 0.005;

function MaskBox(props: {
  mask: Mask;
  index: number;
  selected: boolean;
  wrapperSize: { width: number; height: number };
  onSelect(): void;
  onUpdate(r: NormalizedRect): void;
  onDelete(): void;
}) {
  const { mask, wrapperSize } = props;
  // Live region while dragging; committed once on pointer-up (one edit = one revision).
  const [draft, setDraft] = useState<NormalizedRect | null>(null);
  const drag = useRef<{ mode: 'move' | 'resize'; x: number; y: number; start: NormalizedRect } | null>(null);
  const region = draft ?? mask.region;

  const begin = (mode: 'move' | 'resize', e: PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    e.preventDefault();
    props.onSelect();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { mode, x: e.clientX, y: e.clientY, start: mask.region };
  };
  const move = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || wrapperSize.width <= 0 || wrapperSize.height <= 0) return;
    const dx = (e.clientX - d.x) / wrapperSize.width;
    const dy = (e.clientY - d.y) / wrapperSize.height;
    setDraft(
      clampNormalizedRect(
        d.mode === 'move'
          ? { ...d.start, x: d.start.x + dx, y: d.start.y + dy }
          : { ...d.start, w: d.start.w + dx, h: d.start.h + dy },
      ),
    );
  };
  const end = () => {
    if (drag.current && draft) props.onUpdate(draft);
    drag.current = null;
    setDraft(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const r = mask.region;
    const s = KEY_STEP;
    const map: Record<string, NormalizedRect> = e.shiftKey
      ? {
          ArrowRight: { ...r, w: r.w + s },
          ArrowLeft: { ...r, w: r.w - s },
          ArrowDown: { ...r, h: r.h + s },
          ArrowUp: { ...r, h: r.h - s },
        }
      : {
          ArrowRight: { ...r, x: r.x + s },
          ArrowLeft: { ...r, x: r.x - s },
          ArrowDown: { ...r, y: r.y + s },
          ArrowUp: { ...r, y: r.y - s },
        };
    if (map[e.key]) {
      e.preventDefault();
      props.onUpdate(clampNormalizedRect(map[e.key]!));
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      props.onDelete();
    }
  };

  const label = `Mask ${props.index + 1} (${mask.source === 'manual' ? 'manual' : CATEGORY_LABEL[mask.category ?? 'email'] + ' suggestion'}), applied only when exported. Arrow keys move, Shift+Arrow resizes, Delete removes.`;

  return (
    <div
      className={`mask-box${props.selected ? ' selected' : ''}`}
      data-testid="mask-box"
      data-mask-id={mask.id}
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={props.selected}
      style={normalizedToCssPercent(region)}
      onPointerDown={(e) => begin('move', e)}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onFocus={props.onSelect}
      onKeyDown={onKeyDown}
    >
      <span className="mask-tag">Mask {props.index + 1}</span>
      <span
        className="mask-handle"
        data-testid="mask-resize-handle"
        onPointerDown={(e) => begin('resize', e)}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      />
    </div>
  );
}
