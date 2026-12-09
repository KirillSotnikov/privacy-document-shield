import type { PageSize } from '../modules/session/documentLoader';
import type { ProcessingState } from '../modules/session/processing';
import type { Redaction } from '../modules/review/review';
import { CanvasMount } from './CanvasMount';
import { pageStatusLabel } from './labels';
import { IconAlert, IconCheck, IconCircle, IconSpinner } from './icons';

/** Left sidebar: one thumbnail per page with scan status and counts. */
export function PageSidebar(props: {
  pageSizes: PageSize[];
  thumbnails: (HTMLCanvasElement | null)[];
  processing: ProcessingState;
  redactions: Redaction[];
  currentPage: number;
  onGoTo(pageIndex: number): void;
}) {
  return (
    <nav className="page-sidebar" aria-label="Pages">
      <p className="panel-heading">Pages</p>
      <ol className="thumb-list">
        {props.pageSizes.map((size, i) => {
          const p = props.processing.pages[i];
          const found = props.redactions.filter((r) => r.pageIndex === i && r.source === 'candidate').length;
          const selected = props.redactions.filter((r) => r.pageIndex === i && r.selected).length;
          const status = p?.status ?? 'queued';
          const current = i === props.currentPage;
          const statusText = p ? pageStatusLabel(p) : 'Waiting to scan';
          return (
            <li key={i}>
              <button
                type="button"
                className={`thumb${current ? ' is-current' : ''}`}
                aria-current={current ? 'page' : undefined}
                data-testid="page-thumb"
                data-page={i}
                data-status={status}
                onClick={() => props.onGoTo(i)}
                aria-label={`Page ${i + 1}: ${statusText}, ${found} found, ${selected} selected for redaction`}
              >
                <span className="thumb-frame" style={{ aspectRatio: `${size.widthPx} / ${size.heightPx}` }}>
                  <CanvasMount canvas={props.thumbnails[i] ?? null} className="thumb-canvas-host" />
                  <span className={`thumb-status status-${status}`} title={statusText}>
                    {status === 'scanning' ? (
                      <IconSpinner size={14} />
                    ) : status === 'done' ? (
                      <IconCheck size={14} />
                    ) : status === 'queued' ? (
                      <IconCircle size={14} />
                    ) : (
                      <IconAlert size={14} />
                    )}
                  </span>
                </span>
                <span className="thumb-meta">
                  <span className="thumb-num">{i + 1}</span>
                  <span className="thumb-counts" data-testid="thumb-counts">
                    {status === 'done' || found > 0 || selected > 0 ? `${found} found · ${selected} selected` : statusText}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
