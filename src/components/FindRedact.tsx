import { useState, type FormEvent } from 'react';
import type { Candidate } from '../modules/detection/types';
import { MAX_QUERY_LENGTH } from '../modules/detection/search';
import { pageList, plural } from './labels';
import { IconRedact } from './icons';

export interface SearchOutcome {
  matches: Candidate[];
  /** Pages that were not scanned (cannot be searched). */
  notSearched: number[];
  /** Pages recognised with low OCR confidence (matches may be missed). */
  degraded: number[];
}

/**
 * Find & Redact. The query lives in this component's state only: it is not
 * persisted, logged or sent anywhere, and it is cleared when the panel closes.
 */
export function FindRedact(props: {
  onSearch(query: string, wholeWord: boolean): SearchOutcome;
  onNavigate(c: Candidate): void;
  onRedact(matches: Candidate[]): void;
  onClose(): void;
}) {
  const [query, setQuery] = useState('');
  const [wholeWord, setWholeWord] = useState(false);
  const [outcome, setOutcome] = useState<SearchOutcome | null>(null);
  const [index, setIndex] = useState(0);
  const [redacted, setRedacted] = useState<Set<string>>(() => new Set());

  const run = (e: FormEvent) => {
    e.preventDefault();
    const o = props.onSearch(query, wholeWord);
    setOutcome(o);
    setIndex(0);
    setRedacted(new Set());
    if (o.matches[0]) props.onNavigate(o.matches[0]);
  };
  const go = (d: number) => {
    if (!outcome?.matches.length) return;
    const n = (index + d + outcome.matches.length) % outcome.matches.length;
    setIndex(n);
    props.onNavigate(outcome.matches[n]!);
  };
  const redact = (cs: Candidate[]) => {
    props.onRedact(cs);
    setRedacted((s) => new Set([...s, ...cs.map((c) => c.id)]));
  };

  const matches = outcome?.matches ?? [];
  const current = matches[index];
  const pages = [...new Set(matches.map((m) => m.pageIndex))];

  return (
    <div className="find" data-testid="find-redact">
      <form className="find-form" onSubmit={run} role="search" aria-label="Find text to redact">
        <input
          className="find-input"
          type="search"
          value={query}
          maxLength={MAX_QUERY_LENGTH}
          onChange={(e) => setQuery(e.currentTarget.value)}
          placeholder="Find text, e.g. a name"
          aria-label="Text to find"
          autoComplete="off"
          spellCheck={false}
          data-testid="find-input"
          autoFocus
        />
        <button type="submit" className="btn btn-secondary btn-sm" disabled={query.trim().length < 2} data-testid="find-submit">
          Find
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={props.onClose} data-testid="find-close">
          Close
        </button>
      </form>
      <label className="find-opt">
        <input type="checkbox" checked={wholeWord} onChange={(e) => setWholeWord(e.currentTarget.checked)} data-testid="find-whole-word" /> Whole words only
      </label>

      {outcome && (
        <div className="find-result" aria-live="polite">
          <p className="find-summary" data-testid="find-summary">
            {matches.length === 0
              ? 'No matches in the recognised text.'
              : `${plural(matches.length, 'match', 'matches')} on ${pages.length === 1 ? 'page' : 'pages'} ${pageList(pages)}`}
          </p>
          {matches.length > 0 && (
            <div className="find-nav">
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => go(-1)} aria-label="Previous match" data-testid="find-prev">
                ‹
              </button>
              <span className="find-pos" data-testid="find-position">
                {index + 1} / {matches.length}
              </span>
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => go(1)} aria-label="Next match" data-testid="find-next">
                ›
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                disabled={!current || redacted.has(current.id)}
                onClick={() => current && redact([current])}
                data-testid="find-redact-one"
              >
                {current && redacted.has(current.id) ? 'Redacted' : 'Redact this'}
              </button>
              <button
                type="button"
                className="btn btn-primary btn-xs"
                disabled={matches.every((m) => redacted.has(m.id))}
                onClick={() => redact(matches)}
                data-testid="find-redact-all"
              >
                <IconRedact size={13} /> Redact all
              </button>
            </div>
          )}
          <p className="find-coverage muted small" data-testid="find-coverage">
            Searches text recognised on scanned pages. Handwriting, stylised text and text inside images may not be found.
            {outcome.notSearched.length > 0 && ` Not searched: page ${pageList(outcome.notSearched)} (not scanned).`}
            {outcome.degraded.length > 0 && ` Page ${pageList(outcome.degraded)} was hard to read — check it visually.`}
          </p>
        </div>
      )}
    </div>
  );
}
