import type { DocumentKind } from '../types/contracts';
import type { PageSize } from '../modules/session/documentLoader';
import type { ProcessingState, ScanSummary } from '../modules/session/processing';
import { KIND_LABEL, formatBytes, plural } from './labels';
import { IconAlert, IconCheck, IconFile, IconInfo, IconSpinner, IconStop } from './icons';

export interface DocInfo {
  name: string;
  kind: DocumentKind;
  pageCount: number;
  fileSizeBytes: number;
  pageSizes: PageSize[];
}

/** Overall scan progress 0–1 (completed pages plus the running page's real OCR progress). */
export function overallProgress(processing: ProcessingState): number {
  const n = processing.pages.length;
  if (n === 0) return 0;
  let sum = 0;
  for (const p of processing.pages) {
    if (p.status === 'done' || p.status === 'failed') sum += 1;
    else if (p.status === 'scanning') sum += p.stage === 'recognizing text' ? 0.15 + 0.85 * p.progress : 0.1 * p.progress;
  }
  return sum / n;
}

export function scanStatusText(s: ScanSummary): string {
  if (s.total === 0) return 'Preparing document…';
  if (s.inProgress) {
    return s.activePage !== null ? `Scanning page ${s.activePage + 1} of ${s.total}…` : 'Preparing to scan…';
  }
  if (s.complete) return `${s.done} of ${s.total} ${s.total === 1 ? 'page' : 'pages'} scanned`;
  return `${s.done} of ${s.total} pages scanned · ${plural(s.failed + s.cancelled, 'page')} not scanned`;
}

export function DocumentInfoBar(props: {
  doc: DocInfo;
  processing: ProcessingState;
  summary: ScanSummary;
  detected: number;
  selected: number;
  onCancelScan(): void;
}) {
  const { doc, summary } = props;
  const pct = Math.round(overallProgress(props.processing) * 100);
  const status = scanStatusText(summary);
  const tone = summary.inProgress ? 'busy' : summary.complete ? 'ok' : summary.resolved ? 'warn' : 'error';
  return (
    <div className="infobar" data-testid="doc-meta">
      <div className="infobar-file">
        <IconFile />
        <span className="infobar-name" title={doc.name} data-testid="doc-name">
          {doc.name}
        </span>
      </div>
      <dl className="infobar-facts">
        <div>
          <dt>Format</dt>
          <dd data-testid="doc-kind">{KIND_LABEL[doc.kind]}</dd>
        </div>
        <div>
          <dt>Pages</dt>
          <dd data-testid="doc-pages">{doc.pageCount}</dd>
        </div>
        <div>
          <dt>Found</dt>
          <dd data-testid="detected-count">{props.detected}</dd>
        </div>
        <div>
          <dt>Selected</dt>
          <dd data-testid="selected-count">{props.selected}</dd>
        </div>
      </dl>
      <div className={`infobar-status tone-${tone}`} data-testid="scan-status" data-in-progress={String(summary.inProgress)} data-complete={String(summary.complete)}>
        {summary.inProgress ? <IconSpinner size={16} /> : summary.complete ? <IconCheck size={16} /> : <IconAlert size={16} />}
        <span data-testid="scan-status-text">{status}</span>
        {summary.inProgress && (
          <>
            <progress className="infobar-progress" max={100} value={pct} aria-label="Document scan progress" />
            <button type="button" className="btn btn-ghost btn-sm" onClick={props.onCancelScan} data-testid="cancel-scan">
              <IconStop size={14} /> Stop
            </button>
          </>
        )}
      </div>
      <details className="tech-details">
        <summary aria-label="Technical details">
          <IconInfo size={16} /> <span className="hide-sm">Details</span>
        </summary>
        <div className="tech-panel" role="group" aria-label="Technical details">
          <p className="tech-title">Technical details</p>
          <p className="muted small">
            {formatBytes(doc.fileSizeBytes)} · OCR confidence describes how sure the text engine was about the
            characters, not whether a value is sensitive.
          </p>
          <table className="tech-table">
            <thead>
              <tr>
                <th scope="col">Page</th>
                <th scope="col">Raster</th>
                <th scope="col">Words</th>
                <th scope="col">OCR conf.</th>
                <th scope="col">Time</th>
              </tr>
            </thead>
            <tbody>
              {doc.pageSizes.map((s, i) => {
                const p = props.processing.pages[i];
                const sum = p?.summary;
                return (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td data-testid={`raster-${i}`}>
                      {s.widthPx} × {s.heightPx}
                    </td>
                    <td data-testid={`ocr-words-${i}`}>{sum ? sum.wordCount : '—'}</td>
                    <td>{sum?.meanConfidence != null ? `${sum.meanConfidence.toFixed(0)}%` : '—'}</td>
                    <td>{sum ? `${(sum.durationMs / 1000).toFixed(1)} s` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
