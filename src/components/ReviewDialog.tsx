import type { ExportStage } from '../modules/exporter/exportMaskedPdf';
import type { ValidationCheck } from '../modules/validator/structure';
import type { ProcessingState, ScanSummary } from '../modules/session/processing';
import type { ApprovalStatus, ExportGate, ReviewCounts } from '../modules/review/review';
import { Modal } from './Modal';
import { AppearanceReviewNotice } from './AppearanceNotice';
import type { AppearanceRegion, AppearanceScan } from '../modules/inspection/annotationAppearance';
import { formatBytes, pageList, plural } from './labels';
import { IconAlert, IconCheck, IconCircle, IconDownload, IconInfo, IconSpinner } from './icons';

export type ExportFormat = 'pdf' | 'png';

export type ExportState =
  | { status: 'idle' }
  | { status: 'running'; stage: ExportStage; page: number; pageCount: number }
  | {
      status: 'done';
      url: string;
      fileName: string;
      format: ExportFormat;
      size: number;
      pageCount: number;
      maskCount: number;
      checks: ValidationCheck[];
    }
  | { status: 'failed'; checks: ValidationCheck[] }
  | { status: 'error'; message: string };

const STEPS: { stage: ExportStage | 'ready'; label: string }[] = [
  { stage: 'applying', label: 'Applying redactions' },
  { stage: 'encoding', label: 'Preparing document' },
  { stage: 'verifying', label: 'Checking exported file' },
  { stage: 'ready', label: 'Download ready' },
];

export function ReviewDialog(props: {
  open: boolean;
  summary: ScanSummary;
  processing: ProcessingState;
  counts: ReviewCounts;
  approval: ApprovalStatus;
  gate: ExportGate;
  appearance: AppearanceScan;
  uncoveredAppearances: AppearanceRegion[];
  appearanceAcknowledged: boolean;
  onAcknowledgeAppearances(value: boolean): void;
  onRedactAppearances(): void;
  exportState: ExportState;
  /** Pages in the open document; PNG output is offered only for a single page. */
  pageCount: number;
  exportFormat: ExportFormat;
  onFormatChange(format: ExportFormat): void;
  onApprove(value: boolean): void;
  onExport(): void;
  onClose(): void;
}) {
  const { summary, counts, exportState: ex } = props;
  const running = ex.status === 'running';
  const notScanned = props.processing.pages.map((p, i) => ({ p, i })).filter(({ p }) => p.status !== 'done' && p.status !== 'queued' && p.status !== 'scanning');
  const showReview = ex.status === 'idle' || ex.status === 'error';
  const canConfirm = summary.resolved && counts.selectedTotal > 0;

  let footer;
  if (running) {
    footer = (
      <button type="button" className="btn btn-primary" disabled>
        <IconSpinner /> Exporting…
      </button>
    );
  } else if (ex.status === 'done') {
    footer = (
      <button type="button" className="btn btn-primary" onClick={props.onClose} data-testid="review-done">
        Done
      </button>
    );
  } else if (ex.status === 'failed') {
    footer = (
      <>
        <button type="button" className="btn btn-secondary" onClick={props.onClose}>
          Close
        </button>
        <button type="button" className="btn btn-primary" onClick={props.onExport} disabled={!props.gate.available} data-testid="export-retry">
          Try again
        </button>
      </>
    );
  } else {
    footer = (
      <>
        <button type="button" className="btn btn-secondary" onClick={props.onClose}>
          Keep reviewing
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={props.onExport}
          disabled={!props.gate.available}
          aria-describedby="export-reason"
          data-testid="export-button"
        >
          <IconDownload /> Export &amp; Download
        </button>
      </>
    );
  }

  return (
    <Modal
      open={props.open}
      title={ex.status === 'done' ? 'Download started' : ex.status === 'failed' ? 'Export blocked' : 'Review before export'}
      onClose={props.onClose}
      dismissible={!running}
      size="lg"
      testId="review-dialog"
      footer={footer}
    >
      {showReview && (
        <>
          <dl className="summary-grid" data-testid="review-summary">
            <div>
              <dt>Pages</dt>
              <dd data-testid="sum-pages">{summary.total}</dd>
            </div>
            <div>
              <dt>Scanned</dt>
              <dd data-testid="sum-scanned">{summary.done}</dd>
            </div>
            <div className={summary.failed + summary.cancelled > 0 ? 'is-warn' : ''}>
              <dt>Not scanned</dt>
              <dd data-testid="sum-unscanned">{summary.failed + summary.cancelled}</dd>
            </div>
            <div>
              <dt>Detected</dt>
              <dd data-testid="sum-detected">{counts.suggestions}</dd>
            </div>
            <div>
              <dt>Automatic redactions</dt>
              <dd data-testid="sum-auto">
                {counts.selectedSuggestions}
                <span className="muted"> of {counts.suggestions}</span>
              </dd>
            </div>
            <div>
              <dt>Manual redactions</dt>
              <dd data-testid="sum-manual">{counts.manual}</dd>
            </div>
            <div className="span-2">
              <dt>Pages with redactions</dt>
              <dd data-testid="sum-pages-with">
                {counts.pagesWithRedactions.length > 0 ? pageList(counts.pagesWithRedactions) : 'None'}
              </dd>
            </div>
          </dl>

          {summary.inProgress && (
            <div className="inline-alert is-warn" role="status">
              <IconSpinner />
              <span>Scanning is still in progress. You can confirm once every page has been scanned.</span>
            </div>
          )}
          {notScanned.length > 0 && (
            <div className={`inline-alert ${summary.unresolvedPages.length > 0 ? 'is-error' : 'is-warn'}`} data-testid="review-unscanned">
              <IconAlert />
              <span>
                {notScanned.length === 1 ? 'Page' : 'Pages'} {pageList(notScanned.map((x) => x.i))}{' '}
                {notScanned.length === 1 ? 'was' : 'were'} not scanned automatically.{' '}
                {summary.unresolvedPages.length > 0
                  ? 'Retry scanning or mark them for manual review in the side panel before confirming.'
                  : 'You chose to review them manually; nothing on them was detected automatically.'}
              </span>
            </div>
          )}
          {counts.selectedTotal === 0 && !summary.inProgress && (
            <div className="inline-alert is-warn" data-testid="review-nothing">
              <IconInfo />
              <span>No redactions are selected. Select suggestions or draw a redaction to export a redacted copy.</span>
            </div>
          )}

          <div className="notice">
            <IconInfo />
            <p>
              Automatic detection looks for common kinds of personal information, and it can miss information or flag
              things that are not sensitive. <strong>Anything you don&rsquo;t redact stays visible</strong> in the
              exported file. The export is a new file made only of page images, so its text cannot be selected or
              searched.
            </p>
          </div>

          <AppearanceReviewNotice
            scan={props.appearance}
            uncovered={props.uncoveredAppearances}
            acknowledged={props.appearanceAcknowledged}
            onAcknowledge={props.onAcknowledgeAppearances}
            onRedactAll={props.onRedactAppearances}
          />

          {props.pageCount === 1 && (
            <fieldset className="format-choice" data-testid="export-format">
              <legend>File type</legend>
              <label>
                <input
                  type="radio"
                  name="export-format"
                  value="pdf"
                  checked={props.exportFormat === 'pdf'}
                  onChange={() => props.onFormatChange('pdf')}
                  data-testid="format-pdf"
                />{' '}
                PDF
              </label>
              <label>
                <input
                  type="radio"
                  name="export-format"
                  value="png"
                  checked={props.exportFormat === 'png'}
                  onChange={() => props.onFormatChange('png')}
                  data-testid="format-png"
                />{' '}
                PNG image
              </label>
            </fieldset>
          )}

          <label className={`confirm-check${!canConfirm ? ' is-disabled' : ''}`}>
            <input
              type="checkbox"
              checked={props.approval === 'approved'}
              disabled={!canConfirm}
              onChange={(e) => props.onApprove(e.currentTarget.checked)}
              data-testid="approve-checkbox"
            />
            <span>I have reviewed the document and confirmed the information I want to redact.</span>
          </label>
          {props.approval === 'invalidated' && (
            <p className="warn-text" data-testid="review-invalidated">
              The redactions changed after your last confirmation. Please review and confirm again.
            </p>
          )}
          <p id="export-reason" className="muted small" data-testid="export-reason">
            {props.gate.reason}
          </p>
        </>
      )}

      <div data-testid="export-status" data-status={ex.status === 'done' ? 'passed' : ex.status} aria-live="polite">
        {running && (
          <ol className="steps" aria-label="Export progress">
            {STEPS.map((s, idx) => {
              const cur = STEPS.findIndex((x) => x.stage === ex.stage);
              const state = idx < cur ? 'done' : idx === cur ? 'active' : 'todo';
              return (
                <li key={s.stage} className={`step is-${state}`}>
                  {state === 'done' ? <IconCheck size={16} /> : state === 'active' ? <IconSpinner size={16} /> : <IconCircle size={16} />}
                  <span>
                    {s.label}
                    {state === 'active' && s.stage === 'applying' && ex.pageCount > 1 ? ` (page ${ex.page} of ${ex.pageCount})` : ''}
                    {state === 'active' ? '…' : ''}
                  </span>
                </li>
              );
            })}
          </ol>
        )}

        {ex.status === 'done' && (
          <div className="result result-ok">
            <p className="result-title">
              <IconCheck /> <span data-testid="export-file-name">{ex.fileName}</span>
              <span className="muted"> · {formatBytes(ex.size)}</span>
            </p>
            <p>
              {plural(ex.maskCount, 'redaction')} burned into {ex.format === 'png' ? 'a new PNG image' : plural(ex.pageCount, 'page')}. All {ex.checks.length}{' '}
              mandatory output checks passed before the download was offered.
            </p>
            <p className="muted small" data-testid="export-limitations">
              The checks confirm that the selected regions are solid black and that the new file contains only page
              images. Anything you did not redact is still visible. Open the file and look through it before sharing.
            </p>
            <p className="small">
              Download didn&rsquo;t start?{' '}
              <a href={ex.url} download={ex.fileName} data-testid="download-link">
                Download the file again
              </a>
            </p>
          </div>
        )}

        {ex.status === 'failed' && (
          <div className="inline-alert is-error" role="alert" data-testid="export-blocked">
            <IconAlert />
            <div>
              <p>
                <strong>A mandatory output check failed, so the file was not downloaded.</strong>
              </p>
              <p>
                The generated file did not match the redactions you confirmed. Try exporting again; if it keeps failing,
                start a new document from the original file.
              </p>
            </div>
          </div>
        )}

        {ex.status === 'error' && (
          <div className="inline-alert is-error" role="alert" data-testid="export-error">
            <IconAlert />
            <span>{ex.message}</span>
          </div>
        )}

        {(ex.status === 'done' || ex.status === 'failed') && (
          <details className="checks" open={ex.status === 'failed'}>
            <summary>
              Output checks ({ex.checks.filter((c) => c.passed).length} of {ex.checks.length} passed)
            </summary>
            <ul className="check-list" data-testid="export-checks">
              {ex.checks.map((c) => (
                <li key={c.id} data-check={c.id} data-passed={String(c.passed)}>
                  {c.passed ? <IconCheck size={15} /> : <IconAlert size={15} />}
                  <span>
                    <span className="sr-only">{c.passed ? 'Passed: ' : 'Failed: '}</span>
                    {c.label} <span className="muted">({c.detail})</span>
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Modal>
  );
}
