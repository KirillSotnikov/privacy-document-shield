import type { ReviewState } from '../modules/review/review';
import { CATEGORY_LABEL } from './labels';

export function ReviewPanel(props: {
  state: ReviewState;
  enabled: boolean;
  currentPage: number;
  selectedMaskId: string | null;
  canAddSuggestions: boolean;
  onAddManual(): void;
  onAddAllSuggestions(): void;
  onDelete(id: string): void;
  onApprove(): void;
}) {
  const { state } = props;
  const approvalText =
    state.approval === 'approved'
      ? `Approved (${state.masks.length} mask${state.masks.length === 1 ? '' : 's'}, revision ${state.approvedRevision})`
      : state.approval === 'invalidated'
        ? 'Approval invalidated: masks changed after approval. Review and approve again.'
        : 'Not approved';
  return (
    <section className="panel" aria-labelledby="h-review">
      <h2 id="h-review">4. Review masks</h2>
      <div className="row wrap">
        <button type="button" onClick={props.onAddManual} disabled={!props.enabled}>
          Add manual mask
        </button>
        <button type="button" className="secondary" onClick={props.onAddAllSuggestions} disabled={!props.enabled || !props.canAddSuggestions}>
          Mask all suggestions on this page
        </button>
      </div>
      <ul className="mask-list" data-testid="mask-list">
        {state.masks.map((m, i) => (
          <li key={m.id} className={m.id === props.selectedMaskId ? 'selected' : ''}>
            <span>
              Mask {i + 1} · page {m.pageIndex + 1} ·{' '}
              {m.source === 'manual' ? 'manual' : `${CATEGORY_LABEL[m.category ?? 'email']} suggestion`}
            </span>
            <button type="button" className="link" onClick={() => props.onDelete(m.id)} aria-label={`Delete mask ${i + 1}`}>
              Delete
            </button>
          </li>
        ))}
      </ul>
      {state.masks.length > 0 && (
        <p className="muted small">Select a mask on the page, then drag it or its corner, or use the arrow keys (Shift+arrows resize).</p>
      )}
      <div className="row">
        <button type="button" onClick={props.onApprove} disabled={!props.enabled || state.masks.length === 0 || state.approval === 'approved'}>
          Approve masks
        </button>
      </div>
      <p data-testid="approval-status" data-approval={state.approval} className={state.approval === 'invalidated' ? 'warn' : ''}>
        {approvalText}
      </p>
    </section>
  );
}
