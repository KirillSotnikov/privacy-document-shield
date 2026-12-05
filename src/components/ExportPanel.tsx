import type { ValidationCheck } from '../modules/validator/structure';
import type { ExportGate } from '../modules/review/review';
import { formatBytes } from './labels';

export type ExportState =
  | { status: 'idle' }
  | { status: 'running'; stage: string }
  | { status: 'passed'; url: string; size: number; pageCount: number; maskCount: number; checks: ValidationCheck[] }
  | { status: 'failed'; checks: ValidationCheck[] }
  | { status: 'error'; message: string };

export const EXPORT_FILE_NAME = 'masked-document.pdf';

export function ExportPanel(props: { gate: ExportGate; busy: boolean; state: ExportState; onExport(): void }) {
  const { gate, state } = props;
  const running = state.status === 'running';
  return (
    <section className="panel" aria-labelledby="h-export">
      <h2 id="h-export">5. Export masked PDF</h2>
      <button
        type="button"
        onClick={props.onExport}
        disabled={!gate.available || props.busy || running}
        aria-describedby="export-reason"
        data-testid="export-button"
      >
        Export masked PDF
      </button>
      <p id="export-reason" className="muted small" data-testid="export-reason">
        {gate.reason}
      </p>
      <div data-testid="export-status" data-status={state.status} aria-live="polite">
        {running && <p>{state.stage}…</p>}
        {(state.status === 'passed' || state.status === 'failed') && (
          <>
            <p className={state.status === 'passed' ? 'ok' : 'error'}>
              {state.status === 'passed'
                ? `Output checks passed (${state.checks.length}/${state.checks.length}).`
                : 'Output checks failed. Download blocked.'}
            </p>
            <ul className="check-list" data-testid="export-checks">
              {state.checks.map((c) => (
                <li key={c.id} data-check={c.id} data-passed={String(c.passed)}>
                  <span aria-hidden="true">{c.passed ? '✓' : '✗'}</span> {c.label}
                  <span className="muted small"> ({c.detail})</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {state.status === 'passed' && (
          <>
            <a className="button-like download" href={state.url} download={EXPORT_FILE_NAME} data-testid="download-link">
              Download masked PDF ({formatBytes(state.size)})
            </a>
            <p className="muted small" data-testid="export-limitations">
              {state.pageCount} page(s), {state.maskCount} mask(s) burned in. The file contains only page images (not
              searchable). These checks cover the masked regions and the file structure only: anything you did not
              mask is still visible. Open and review the file before sharing it.
            </p>
          </>
        )}
        {state.status === 'error' && (
          <p className="error" role="alert">
            {state.message}
          </p>
        )}
      </div>
    </section>
  );
}
