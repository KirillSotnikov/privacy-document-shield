import { useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import type { NormalizedRect } from '../types/contracts';
import type { Redaction } from '../modules/review/review';
import {
  clampNormalizedRect,
  normalizedToCssPercent,
  rectFromPoints,
  resizeRect,
  type ResizeCorner,
} from '../modules/renderer/geometry';
import { categoryOf, entityName } from './labels';
import { IconEye, IconRedact, IconTrash } from './icons';

export type Tool = 'select' | 'redact';
export type ViewMode = 'review' | 'preview';

export interface RedactionHandlers {
  onActivate(id: string | null): void;
  onUpdate(id: string, region: NormalizedRect): void;
  onAddManual(pageIndex: number, region: NormalizedRect): void;
  onSetSelected(id: string, selected: boolean): void;
  onRemove(id: string): void;
}

/** Smallest drawn rectangle accepted, in CSS pixels (avoids accidental clicks creating masks). */
const MIN_DRAW_PX = 6;
const KEY_STEP = 0.005;

export function redactionLabel(r: Redaction): string {
  if (r.source === 'manual') return 'Manual redaction';
  return r.entityTypes.length ? r.entityTypes.map(entityName).join(' + ') : 'Suggestion';
}

/**
 * Interactive overlay for one page. All geometry is normalised to the page, and
 * pointer positions are converted using the layer's live bounding box, so zoom,
 * scrolling and responsive layout never change what a redaction covers.
 */
export function RedactionLayer(
  props: {
    pageIndex: number;
    redactions: Redaction[];
    activeId: string | null;
    tool: Tool;
    viewMode: ViewMode;
    editable: boolean;
  } & RedactionHandlers,
) {
  const layerRef = useRef<HTMLDivElement>(null);
  const drawStart = useRef<{ x: number; y: number; id: number } | null>(null);
  const [draft, setDraft] = useState<NormalizedRect | null>(null);
  const preview = props.viewMode === 'preview';
  const drawing = props.tool === 'redact' && props.editable && !preview;

  const toPoint = (e: PointerEvent) => {
    const r = layerRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, w: r.width, h: r.height };
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (drawing) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const p = toPoint(e);
      drawStart.current = { x: p.x, y: p.y, id: e.pointerId };
      setDraft({ x: p.x, y: p.y, w: 0, h: 0 });
    } else if (e.target === e.currentTarget) {
      props.onActivate(null);
    }
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const s = drawStart.current;
    if (!s || s.id !== e.pointerId) return;
    const p = toPoint(e);
    setDraft(rectFromPoints(s.x, s.y, p.x, p.y));
  };
  const finishDraw = (e: PointerEvent<HTMLDivElement>, commit: boolean) => {
    const s = drawStart.current;
    if (!s || s.id !== e.pointerId) return;
    drawStart.current = null;
    const p = toPoint(e);
    const r = rectFromPoints(s.x, s.y, p.x, p.y);
    setDraft(null);
    if (commit && r.w * p.w >= MIN_DRAW_PX && r.h * p.h >= MIN_DRAW_PX) props.onAddManual(props.pageIndex, r);
  };

  return (
    <div
      ref={layerRef}
      className={`redaction-layer${drawing ? ' is-drawing' : ''}${preview ? ' is-preview' : ''}`}
      data-testid="redaction-layer"
      data-page={props.pageIndex}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finishDraw(e, true)}
      onPointerCancel={(e) => finishDraw(e, false)}
    >
      {props.redactions.map((r) => (
        <RedactionBox
          key={r.id}
          redaction={r}
          active={props.activeId === r.id && !preview && !drawing}
          interactive={props.editable && !drawing && !preview}
          layerRef={layerRef}
          handlers={props}
        />
      ))}
      {draft && (
        <div className="rbox draw-preview" data-testid="draw-preview" style={draft.w > 0 && draft.h > 0 ? normalizedToCssPercent(draft) : undefined} />
      )}
    </div>
  );
}

type DragMode = 'move' | ResizeCorner;

function RedactionBox(props: {
  redaction: Redaction;
  active: boolean;
  interactive: boolean;
  layerRef: RefObject<HTMLDivElement | null>;
  handlers: RedactionHandlers;
}) {
  const { redaction: r, handlers } = props;
  const [live, setLive] = useState<NormalizedRect | null>(null);
  const drag = useRef<{ mode: DragMode; x: number; y: number; start: NormalizedRect; id: number } | null>(null);
  const region = live ?? r.region;
  const editableGeometry = props.interactive && r.selected;
  const entity = r.entityTypes[0];
  const category = entity ? categoryOf(entity) : undefined;

  const begin = (mode: DragMode, e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !props.interactive) return;
    e.stopPropagation();
    handlers.onActivate(r.id);
    if (!editableGeometry) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { mode, x: e.clientX, y: e.clientY, start: r.region, id: e.pointerId };
  };
  const beginResize = (e: PointerEvent<HTMLElement>) => begin(e.currentTarget.dataset.corner as ResizeCorner, e);
  const move = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    const layer = props.layerRef.current;
    if (!d || d.id !== e.pointerId || !layer) return;
    const box = layer.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return;
    const dx = (e.clientX - d.x) / box.width;
    const dy = (e.clientY - d.y) / box.height;
    setLive(
      d.mode === 'move'
        ? clampNormalizedRect({ ...d.start, x: d.start.x + dx, y: d.start.y + dy })
        : resizeRect(d.start, d.mode, dx, dy),
    );
  };
  const end = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    // One gesture = one committed edit (one undo step, one revision).
    if (live) handlers.onUpdate(r.id, live);
    setLive(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || !props.interactive) return;
    const g = r.region;
    const s = KEY_STEP;
    if (e.key.startsWith('Arrow') && editableGeometry) {
      const next: Record<string, NormalizedRect> = e.shiftKey
        ? {
            ArrowRight: { ...g, w: g.w + s },
            ArrowLeft: { ...g, w: g.w - s },
            ArrowDown: { ...g, h: g.h + s },
            ArrowUp: { ...g, h: g.h - s },
          }
        : {
            ArrowRight: { ...g, x: g.x + s },
            ArrowLeft: { ...g, x: g.x - s },
            ArrowDown: { ...g, y: g.y + s },
            ArrowUp: { ...g, y: g.y - s },
          };
      if (next[e.key]) {
        e.preventDefault();
        e.stopPropagation();
        handlers.onUpdate(r.id, clampNormalizedRect(next[e.key]!));
      }
    } else if ((e.key === 'Enter' || e.key === ' ') && r.source === 'candidate') {
      e.preventDefault();
      e.stopPropagation();
      handlers.onSetSelected(r.id, !r.selected);
    }
  };

  const status = r.source === 'manual' ? 'will be redacted' : r.selected ? 'will be redacted' : 'not redacted';
  const help =
    r.source === 'candidate'
      ? 'Enter toggles redaction. Arrow keys move, Shift+Arrow keys resize, Delete removes.'
      : 'Arrow keys move, Shift+Arrow keys resize, Delete removes.';
  const cls = [
    'rbox',
    `src-${r.source}`,
    r.selected ? 'is-selected' : 'is-deselected',
    category ? `cat-${category}` : '',
    props.active ? 'is-active' : '',
    r.adjusted ? 'is-adjusted' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={cls}
      style={normalizedToCssPercent(region)}
      data-testid="redaction-box"
      data-id={r.id}
      data-page={r.pageIndex}
      data-source={r.source}
      data-category={category ?? 'manual'}
      data-entity={entity ?? 'manual'}
      data-selected={String(r.selected)}
      role="button"
      tabIndex={props.interactive ? 0 : -1}
      aria-pressed={props.active}
      aria-label={`${redactionLabel(r)} on page ${r.pageIndex + 1}, ${status}. ${help}`}
      title={`${redactionLabel(r)} · ${status}`}
      onPointerDown={(e) => begin('move', e)}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onFocus={(e) => {
        if (e.target === e.currentTarget && props.interactive) handlers.onActivate(r.id);
      }}
      onKeyDown={onKeyDown}
    >
      {props.active && (
        <>
          {editableGeometry &&
            (['nw', 'ne', 'sw', 'se'] as const).map((c) => (
              <span
                key={c}
                className={`rhandle h-${c}`}
                data-testid={`resize-${c}`}
                data-corner={c}
                onPointerDown={beginResize}
                onPointerMove={move}
                onPointerUp={end}
                onPointerCancel={end}
              />
            ))}
          <div
            className={`rbox-menu${region.y < 0.06 ? ' below' : ''}`}
            role="toolbar"
            aria-label="Redaction actions"
            data-testid="redaction-menu"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span className={`rbox-menu-label${category ? ` cat-${category}` : ''}`}>
              {redactionLabel(r)}
              {r.source === 'candidate' && !r.selected ? ' · not redacted' : ''}
            </span>
            {r.source === 'candidate' ? (
              r.selected ? (
                <button type="button" className="btn btn-ghost btn-xs" onClick={() => handlers.onSetSelected(r.id, false)} data-testid="menu-deselect">
                  <IconEye size={14} /> Keep visible
                </button>
              ) : (
                <button type="button" className="btn btn-ghost btn-xs" onClick={() => handlers.onSetSelected(r.id, true)} data-testid="menu-restore">
                  <IconRedact size={14} /> Redact
                </button>
              )
            ) : (
              <button type="button" className="btn btn-ghost btn-xs danger" onClick={() => handlers.onRemove(r.id)} data-testid="menu-delete">
                <IconTrash size={14} /> Delete
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
