import type { Candidate } from '../types/contracts';
import { CATEGORY_LABEL } from './labels';

export function CandidateList(props: {
  candidates: Candidate[];
  currentPage: number;
  maskedCandidateIds: Set<string>;
  onAddMask(c: Candidate): void;
}) {
  const { candidates } = props;
  const counts = candidates.reduce<Record<string, number>>((acc, c) => {
    acc[c.category] = (acc[c.category] ?? 0) + 1;
    return acc;
  }, {});
  return (
    <section className="panel" aria-labelledby="h-cand">
      <h2 id="h-cand">
        3. Detected candidates (<span data-testid="candidate-count">{candidates.length}</span>)
      </h2>
      <p className="muted small">
        Suggestions from pattern rules. OCR confidence is how sure the OCR engine was about the characters, not
        whether the value is sensitive.
      </p>
      {candidates.length > 0 && (
        <p className="small" data-testid="candidate-summary">
          {(['email', 'phone', 'date'] as const)
            .filter((k) => counts[k])
            .map((k) => `${CATEGORY_LABEL[k]}: ${counts[k]}`)
            .join(' · ')}
        </p>
      )}
      <ul className="candidate-list" data-testid="candidate-list">
        {candidates.map((c) => (
          <li
            key={c.id}
            data-testid="candidate-item"
            data-category={c.category}
            data-page={c.pageIndex}
            className={c.pageIndex === props.currentPage ? '' : 'other-page'}
          >
            <span className={`chip cat-${c.category}`}>{CATEGORY_LABEL[c.category]}</span>
            <span className="cand-text" data-testid="candidate-text">
              {c.text}
            </span>
            <span className="cand-meta">
              Page {c.pageIndex + 1} · OCR {Math.round(c.minOcrConfidence)}%
            </span>
            <button
              type="button"
              className="link"
              onClick={() => props.onAddMask(c)}
              disabled={props.maskedCandidateIds.has(c.id)}
              aria-label={`Add mask for ${CATEGORY_LABEL[c.category]} candidate on page ${c.pageIndex + 1}`}
            >
              {props.maskedCandidateIds.has(c.id) ? 'Masked' : 'Add mask'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
