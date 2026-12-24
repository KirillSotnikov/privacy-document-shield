import { useEffect, useRef, useState } from 'react';
import type { ProcessingState, ScanSummary } from '../modules/session/processing';
import type { ApprovalStatus, Redaction, ReviewCounts } from '../modules/review/review';
import type { Candidate, DocumentFinding, SensitiveCategory } from '../modules/detection/types';
import type { DetectionProfile } from '../modules/detection/profiles';
import { CATEGORY_NAME, CATEGORY_ORDER, CONFIDENCE_LABEL, categoryOf, entityName, maskSecret, pageStatusLabel, plural } from './labels';
import { IconAlert, IconCheck, IconEye, IconInfo, IconRedact, IconRefresh, IconSpinner, IconTrash } from './icons';
import { FindRedact, type SearchOutcome } from './FindRedact';
import { AppearancePanel } from './AppearanceNotice';
import type { AppearanceRegion, AppearanceScan } from '../modules/inspection/annotationAppearance';

type GroupBy = 'category' | 'page';

/** A suggestion is "less likely" when every candidate behind it has low confidence. */
export function isLowConfidence(r: Redaction, candidates: ReadonlyMap<string, Candidate>): boolean {
  if (r.source !== 'candidate' || r.candidateIds.length === 0) return false;
  return r.candidateIds.every((id) => candidates.get(id)?.confidence === 'low');
}

export function SensitivePanel(props: {
  redactions: Redaction[];
  candidates: ReadonlyMap<string, Candidate>;
  findings: DocumentFinding[];
  profile: DetectionProfile;
  showLow: boolean;
  onShowLow(v: boolean): void;
  onChangeProfile(): void;
  onSearch(query: string, wholeWord: boolean): SearchOutcome;
  onSearchNavigate(c: Candidate): void;
  onRedactMatches(cs: Candidate[]): void;
  processing: ProcessingState;
  summary: ScanSummary;
  counts: ReviewCounts;
  approval: ApprovalStatus;
  activeId: string | null;
  onNavigate(r: Redaction): void;
  onSetSelected(ids: string[], selected: boolean): void;
  onRemove(id: string): void;
  onRetry(pageIndexes: number[]): void;
  onManualReview(pageIndex: number, value: boolean): void;
  onStartRedact(): void;
  onOpenReview(): void;
  appearance: AppearanceScan;
  uncoveredAppearances: AppearanceRegion[];
  onRedactAppearances(): void;
}) {
  const [groupBy, setGroupBy] = useState<GroupBy>('category');
  const [finding, setFinding] = useState(false);
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
  const [why, setWhy] = useState<string | null>(null);
  const allSuggestions = props.redactions.filter((r) => r.source === 'candidate');
  const lowItems = allSuggestions.filter((r) => !r.selected && isLowConfidence(r, props.candidates));
  const lowIds = new Set(lowItems.map((r) => r.id));
  const suggestions = props.showLow ? allSuggestions : allSuggestions.filter((r) => !lowIds.has(r.id));
  const manual = props.redactions.filter((r) => r.source === 'manual');
  const { summary, counts } = props;
  const listRef = useRef<HTMLDivElement>(null);

  // Keep the active item visible when it is selected on the document.
  useEffect(() => {
    if (!props.activeId) return;
    listRef.current
      ?.querySelector(`[data-id="${CSS.escape(props.activeId)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [props.activeId]);

  const cands = (r: Redaction) => r.candidateIds.map((id) => props.candidates.get(id)).filter((c): c is Candidate => !!c);
  const isSecret = (r: Redaction) => cands(r).some((c) => c.secret);
  const textOf = (r: Redaction) => {
    const t = [...new Set(cands(r).map((c) => c.text))].join(' · ');
    return isSecret(r) && !revealed.has(r.id) ? maskSecret(t) : t;
  };
  const labelOf = (r: Redaction) => {
    const cs = cands(r);
    const names = cs.length ? [...new Set(cs.map((c) => c.label))] : r.entityTypes.map(entityName);
    return names.join(' + ') || 'Suggestion';
  };
  const bestOf = (r: Redaction) => cands(r).sort((a, b) => b.score - a.score)[0];
  const catOf = (r: Redaction): SensitiveCategory => (r.entityTypes[0] ? categoryOf(r.entityTypes[0]) : 'custom');

  const item = (r: Redaction, showCategory: boolean, showPage: boolean) => {
    const cat = catOf(r);
    const label = labelOf(r);
    const best = bestOf(r);
    const secret = isSecret(r);
    const evidence = [...new Map(cands(r).flatMap((c) => c.evidence).map((e) => [e.label, e])).values()];
    return (
      <li
        key={r.id}
        className={`finding${r.selected ? ' is-selected' : ' is-deselected'}${props.activeId === r.id ? ' is-active' : ''}`}
        data-testid="candidate-item"
        data-id={r.id}
        data-category={cat}
        data-entity={r.entityTypes[0]}
        data-confidence={best?.confidence}
        data-page={r.pageIndex}
        data-selected={String(r.selected)}
      >
        <input
          type="checkbox"
          className="check"
          checked={r.selected}
          onChange={(e) => props.onSetSelected([r.id], e.currentTarget.checked)}
          aria-label={`Redact ${label} on page ${r.pageIndex + 1}`}
          data-testid="candidate-toggle"
        />
        <div className="finding-body">
          <button type="button" className="finding-main" onClick={() => props.onNavigate(r)} title="Show on the document">
            <span className="finding-label">
              <span className={`dot cat-${cat}`} aria-hidden="true" />
              {label}
              {showCategory && <span className="finding-cat"> · {CATEGORY_NAME[cat]}</span>}
            </span>
            <span className={`finding-text${secret && !revealed.has(r.id) ? ' is-masked' : ''}`} data-testid="candidate-text">
              {textOf(r) || label}
            </span>
          </button>
          <span className="finding-meta">
            {best && (
              <span className={`conf conf-${best.confidence}`} data-testid="candidate-confidence">
                {CONFIDENCE_LABEL[best.confidence]}
              </span>
            )}
            {showPage && <span>Page {r.pageIndex + 1}</span>}
            {!r.selected && <span className="finding-state">Visible</span>}
            {r.adjusted && <span className="finding-state">Adjusted</span>}
            {evidence.length > 0 && (
              <button
                type="button"
                className="btn btn-link btn-xs"
                aria-expanded={why === r.id}
                onClick={() => setWhy((w) => (w === r.id ? null : r.id))}
                data-testid="candidate-why"
              >
                Why?
              </button>
            )}
            {secret && (
              <button
                type="button"
                className="btn btn-link btn-xs"
                onClick={() =>
                  setRevealed((s) => {
                    const n = new Set(s);
                    if (n.has(r.id)) n.delete(r.id);
                    else n.add(r.id);
                    return n;
                  })
                }
                aria-pressed={revealed.has(r.id)}
                data-testid="candidate-reveal"
              >
                <IconEye size={12} /> {revealed.has(r.id) ? 'Hide' : 'Show'}
              </button>
            )}
          </span>
          {why === r.id && (
            <ul className="why" data-testid="candidate-evidence">
              {evidence.map((e) => (
                <li key={e.label} className={`why-${e.kind}`}>
                  {e.label}
                </li>
              ))}
              {best?.geometry === 'approximate' && <li className="why-geometry">Box position is estimated — check that it covers the text.</li>}
            </ul>
          )}
        </div>
      </li>
    );
  };

  const groupHeader = (title: string, items: Redaction[], key: string, cat?: SensitiveCategory) => {
    const sel = items.filter((r) => r.selected).length;
    const all = sel === items.length;
    return (
      <div className="group-head">
        <input
          type="checkbox"
          className="check"
          checked={all}
          ref={(el) => {
            if (el) el.indeterminate = sel > 0 && !all;
          }}
          onChange={() => props.onSetSelected(items.map((r) => r.id), !all)}
          aria-label={`Redact all ${title.toLowerCase()}`}
          data-testid={`group-toggle-${key}`}
        />
        {cat && <span className={`dot cat-${cat}`} aria-hidden="true" />}
        <span className="group-title">{title}</span>
        <span className="group-count" data-testid={`group-count-${key}`}>
          {sel}/{items.length}
        </span>
      </div>
    );
  };

  const unresolved = summary.unresolvedPages;
  const manualPages = props.processing.pages
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => (p.status === 'failed' || p.status === 'cancelled') && p.manualReview);

  return (
    <aside className="info-panel" aria-label="Sensitive information" data-testid="sensitive-panel">
      <div className="info-head">
        <h2 className="panel-title">Sensitive information</h2>
        <p className="info-sub" data-testid="candidate-summary">
          {summary.inProgress && allSuggestions.length === 0
            ? 'Looking for sensitive information…'
            : `${counts.selectedTotal} of ${allSuggestions.length + manual.length} selected for redaction`}
        </p>
        <span className="sr-only" data-testid="candidate-count">
          {allSuggestions.length}
        </span>
        <p className="profile-row">
          <span className="muted">Profile:</span>{' '}
          <span data-testid="profile-current">{props.profile.name}</span>
          <button type="button" className="btn btn-link btn-xs" onClick={props.onChangeProfile} data-testid="change-profile">
            Change
          </button>
        </p>
      </div>

      {(unresolved.length > 0 || manualPages.length > 0) && (
        <div className="attention" data-testid="attention">
          {unresolved.map((i) => {
            const p = props.processing.pages[i]!;
            return (
              <div key={i} className="inline-alert is-error" role="alert" data-testid="page-attention" data-page={i}>
                <IconAlert />
                <div>
                  <p>
                    <strong>Page {i + 1} was not scanned.</strong> {p.error ?? 'Scanning was stopped before this page.'}
                  </p>
                  <div className="row">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => props.onRetry([i])} data-testid="retry-page">
                      <IconRefresh size={14} /> Retry
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => props.onManualReview(i, true)} data-testid="manual-review-page">
                      I&rsquo;ll review it manually
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          {unresolved.length > 1 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => props.onRetry(unresolved)} data-testid="retry-all">
              <IconRefresh size={14} /> Retry all unscanned pages
            </button>
          )}
          {manualPages.map(({ p, i }) => (
            <div key={i} className="inline-alert is-warn" data-testid="page-manual-note" data-page={i}>
              <IconInfo />
              <div>
                <p>
                  Page {i + 1}: {pageStatusLabel(p)}. Nothing on it was detected automatically — draw redactions over
                  anything sensitive.
                </p>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => props.onRetry([i])}>
                  <IconRefresh size={14} /> Scan it instead
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {finding ? (
        <FindRedact onSearch={props.onSearch} onNavigate={props.onSearchNavigate} onRedact={props.onRedactMatches} onClose={() => setFinding(false)} />
      ) : null}

      <div className="info-controls">
        <div className="segmented" role="group" aria-label="Group findings">
          <button
            type="button"
            className={`btn btn-seg${groupBy === 'category' ? ' is-on' : ''}`}
            aria-pressed={groupBy === 'category'}
            onClick={() => setGroupBy('category')}
            data-testid="group-by-category"
          >
            By category
          </button>
          <button
            type="button"
            className={`btn btn-seg${groupBy === 'page' ? ' is-on' : ''}`}
            aria-pressed={groupBy === 'page'}
            onClick={() => setGroupBy('page')}
            data-testid="group-by-page"
          >
            By page
          </button>
        </div>
        <div className="row">
          {!finding && (
            <button type="button" className="btn btn-link" onClick={() => setFinding(true)} disabled={summary.done === 0} data-testid="open-find">
              Find text
            </button>
          )}
          <button
            type="button"
            className="btn btn-link"
            onClick={() => props.onSetSelected(suggestions.map((r) => r.id), true)}
            disabled={suggestions.length === 0 || counts.selectedSuggestions === suggestions.length}
            data-testid="select-all"
          >
            Select all
          </button>
          <button
            type="button"
            className="btn btn-link"
            onClick={() => props.onSetSelected(suggestions.map((r) => r.id), false)}
            disabled={counts.selectedSuggestions === 0}
            title="Deselect every automatic suggestion. Manual redactions are kept."
            data-testid="clear-suggestions"
          >
            Clear suggestions
          </button>
        </div>
      </div>

      <div className="info-list" ref={listRef} data-testid="candidate-list">
        {summary.inProgress && (
          <p className="scan-note" data-testid="scan-note">
            <IconSpinner size={14} /> {summary.activePage !== null ? `Scanning page ${summary.activePage + 1} of ${summary.total}` : 'Preparing'} —
            results appear as each page is finished.
          </p>
        )}

        {!summary.inProgress && allSuggestions.length === 0 && summary.done > 0 && (
          <div className="empty-findings" data-testid="no-findings">
            <IconInfo />
            <p>
              <strong>
                {summary.complete
                  ? 'No sensitive information was detected automatically.'
                  : 'No sensitive information was found on the scanned pages.'}
              </strong>
            </p>
            <p className="muted">
              Automatic detection covers common identifiers, contact details, financial data and credentials, and it can
              miss things — especially names in running text, handwriting and unusual formats. Scroll through the
              document, use Find text, and cover anything else you don&rsquo;t want to share.
            </p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={props.onStartRedact}>
              <IconRedact size={14} /> Add a redaction
            </button>
          </div>
        )}

        {groupBy === 'category'
          ? CATEGORY_ORDER.map((cat) => {
              const items = suggestions.filter((r) => catOf(r) === cat);
              if (items.length === 0) return null;
              return (
                <section key={cat} className="group" data-testid="category-group" data-category={cat} aria-label={CATEGORY_NAME[cat]}>
                  {groupHeader(CATEGORY_NAME[cat], items, cat, cat)}
                  <ul className="finding-list">{items.map((r) => item(r, false, true))}</ul>
                </section>
              );
            })
          : props.processing.pages.map((_, i) => {
              const items = suggestions.filter((r) => r.pageIndex === i);
              if (items.length === 0) return null;
              return (
                <section key={i} className="group" data-testid="page-group" data-page={i} aria-label={`Page ${i + 1}`}>
                  {groupHeader(`Page ${i + 1}`, items, `page-${i}`)}
                  <ul className="finding-list">{items.map((r) => item(r, true, false))}</ul>
                </section>
              );
            })}

        {lowItems.length > 0 && (
          <button type="button" className="btn btn-link btn-sm low-toggle" onClick={() => props.onShowLow(!props.showLow)} aria-pressed={props.showLow} data-testid="toggle-low">
            {props.showLow ? 'Hide less likely findings' : `Show ${plural(lowItems.length, 'less likely finding')}`}
          </button>
        )}

        {manual.length > 0 && (
          <section className="group" data-testid="manual-group" aria-label="Manual redactions">
            <div className="group-head">
              <span className="dot manual" aria-hidden="true" />
              <span className="group-title">Manual redactions</span>
              <span className="group-count">{manual.length}</span>
            </div>
            <ul className="finding-list">
              {manual.map((r, n) => (
                <li
                  key={r.id}
                  className={`finding is-selected manual${props.activeId === r.id ? ' is-active' : ''}`}
                  data-testid="manual-item"
                  data-id={r.id}
                  data-page={r.pageIndex}
                >
                  <button type="button" className="finding-main" onClick={() => props.onNavigate(r)} title="Show on the document">
                    <span className="finding-text">Manual redaction {n + 1}</span>
                    <span className="finding-meta">Page {r.pageIndex + 1}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-icon btn-sm"
                    onClick={() => props.onRemove(r.id)}
                    aria-label={`Delete manual redaction ${n + 1} on page ${r.pageIndex + 1}`}
                    data-testid="manual-delete"
                  >
                    <IconTrash size={15} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <AppearancePanel scan={props.appearance} uncovered={props.uncoveredAppearances} onRedactAll={props.onRedactAppearances} />
      <HiddenInfo findings={props.findings} />

      <div className="info-foot">
        <div
          className={`approval approval-${props.approval}`}
          data-testid="approval-status"
          data-approval={props.approval}
          role="status"
        >
          {props.approval === 'approved' ? <IconCheck size={16} /> : props.approval === 'invalidated' ? <IconAlert size={16} /> : <IconInfo size={16} />}
          <span>
            {props.approval === 'approved'
              ? 'Review confirmed for the current redactions.'
              : props.approval === 'invalidated'
                ? 'Redactions changed after you confirmed. Confirm again before exporting.'
                : summary.inProgress
                  ? 'Review after scanning finishes.'
                  : 'Not confirmed yet.'}
          </span>
        </div>
        <p className="foot-counts muted small">
          {plural(counts.selectedSuggestions, 'suggestion')} + {plural(counts.manual, 'manual redaction')} selected
          {counts.pagesWithRedactions.length > 0 && ` · ${plural(counts.pagesWithRedactions.length, 'page')}`}
        </p>
        <button type="button" className="btn btn-secondary btn-block" onClick={props.onOpenReview} disabled={summary.inProgress} data-testid="open-review">
          Review summary &amp; confirm
        </button>
        <p className="disclaimer">
          Automatic detection can miss information. Anything you don&rsquo;t redact stays visible; output checks do not
          guarantee anonymity.
        </p>
      </div>
    </aside>
  );
}

const STATUS_LABEL: Record<DocumentFinding['status'], string> = {
  found: 'Found',
  'not-found': 'Not detected',
  'not-inspected': 'Not checked',
  failed: 'Check failed',
};

/** Metadata and hidden content: never masked, summarised without raw values. */
function HiddenInfo(props: { findings: DocumentFinding[] }) {
  const [open, setOpen] = useState(false);
  if (props.findings.length === 0) return null;
  const found = props.findings.filter((f) => f.status === 'found');
  const problems = props.findings.filter((f) => f.status === 'failed' || f.status === 'not-inspected');
  const clear = props.findings.filter((f) => f.status === 'not-found');
  return (
    <section className={`hidden-info${found.length ? ' has-found' : ''}`} data-testid="hidden-info" data-found={found.length}>
      <button type="button" className="hidden-head" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid="hidden-info-toggle">
        <span className="group-title">Hidden information</span>
        <span className="group-count">{found.length ? `${found.length} found` : problems.length ? `${problems.length} not checked` : 'none found'}</span>
      </button>
      {open && (
        <div className="hidden-body">
          <p className="muted small">
            Metadata and hidden content are not shown on the page and cannot be masked. The redacted PDF is rebuilt from
            page images, so none of it is carried over.
          </p>
          <ul className="hidden-list">
            {[...found, ...problems].map((f) => (
              <li key={f.id} className={`hidden-item is-${f.status}`} data-testid="hidden-item" data-kind={f.kind} data-status={f.status}>
                <span className="hidden-label">
                  {f.label} <span className={`hstatus hstatus-${f.status}`}>{STATUS_LABEL[f.status]}</span>
                </span>
                {f.detail && <span className="hidden-detail">{f.detail}</span>}
              </li>
            ))}
          </ul>
          {clear.length > 0 && (
            <p className="muted small" data-testid="hidden-clear">
              Not detected: {clear.map((f) => f.label.toLowerCase()).join(', ')}.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
