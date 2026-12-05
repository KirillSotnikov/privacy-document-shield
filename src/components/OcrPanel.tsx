import type { Candidate } from '../types/contracts';
import { ocrStageLabel } from './labels';

export interface OcrSummary {
  wordCount: number;
  lineCount: number;
  meanConfidence: number | null;
  durationMs: number;
}

export type PageOcrState =
  | { status: 'idle' }
  | { status: 'running'; stage: string; progress: number }
  | { status: 'done'; candidates: Candidate[]; summary: OcrSummary }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

export function OcrPanel(props: {
  enabled: boolean;
  pageIndex: number;
  state: PageOcrState;
  onRun(): void;
  onCancel(): void;
}) {
  const { state } = props;
  const running = state.status === 'running';
  const pct = running ? Math.round(state.progress * 100) : 0;
  return (
    <section className="panel" aria-labelledby="h-ocr">
      <h2 id="h-ocr">2. Local OCR &amp; detection</h2>
      <div className="row">
        <button type="button" onClick={props.onRun} disabled={!props.enabled || running}>
          {state.status === 'done' || state.status === 'error' || state.status === 'cancelled'
            ? `Re-run OCR on page ${props.pageIndex + 1}`
            : `Run OCR on page ${props.pageIndex + 1}`}
        </button>
        <button type="button" className="secondary" onClick={props.onCancel} disabled={!running}>
          Cancel OCR
        </button>
      </div>
      <div data-testid="ocr-status" data-status={state.status}>
        {state.status === 'idle' && <p className="muted">Not run on this page yet.</p>}
        {running && (
          <>
            <p>
              {ocrStageLabel(state.stage)}… {pct}%
            </p>
            <progress max={100} value={pct} aria-label="OCR stage progress" />
          </>
        )}
        {state.status === 'done' && (
          <p>
            Recognised <strong data-testid="ocr-word-count">{state.summary.wordCount}</strong> words on{' '}
            {state.summary.lineCount} lines in {(state.summary.durationMs / 1000).toFixed(1)} s
            {state.summary.meanConfidence !== null && (
              <> · mean OCR confidence {state.summary.meanConfidence.toFixed(0)}%</>
            )}
            .
          </p>
        )}
        {state.status === 'cancelled' && <p className="muted">OCR cancelled. No results were kept.</p>}
        {state.status === 'error' && (
          <p className="error" role="alert">
            {state.message}
          </p>
        )}
      </div>
    </section>
  );
}
