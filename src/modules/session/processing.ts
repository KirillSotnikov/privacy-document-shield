/**
 * Document-wide processing state (pure reducer): one entry per page with its
 * scan status, real OCR progress, detected candidates and a technical summary.
 *
 * Only the candidates and counts are kept; the full OCR word list (raw text)
 * is dropped as soon as detection has run. Nothing here is persisted.
 */
import type { Candidate } from '../../types/contracts';

export type PageScanStatus = 'queued' | 'scanning' | 'done' | 'failed' | 'cancelled';

export interface OcrSummary {
  wordCount: number;
  lineCount: number;
  meanConfidence: number | null;
  durationMs: number;
}

export interface PageScanState {
  status: PageScanStatus;
  /** OCR stage reported by the engine (only while scanning). */
  stage: string;
  /** 0–1 progress of the current OCR stage (only while scanning). */
  progress: number;
  candidates: Candidate[];
  summary: OcrSummary | null;
  /** Safe, user-facing error message (failed pages only). */
  error: string | null;
  /**
   * The user explicitly chose to review this unscanned page manually instead of
   * retrying. Only meaningful for failed/cancelled pages.
   */
  manualReview: boolean;
}

export interface ProcessingState {
  pages: PageScanState[];
}

export type ProcessingAction =
  | { type: 'init'; pageCount: number }
  | { type: 'page-started'; pageIndex: number }
  | { type: 'page-progress'; pageIndex: number; stage: string; progress: number }
  | { type: 'page-done'; pageIndex: number; candidates: Candidate[]; summary: OcrSummary }
  /** Detection profile changed: new default selection for already scanned pages (no re-scan). */
  | { type: 'replace-candidates'; byPage: ReadonlyMap<number, Candidate[]> }
  | { type: 'page-failed'; pageIndex: number; message: string }
  | { type: 'cancelled' }
  | { type: 'retry'; pageIndexes: number[] }
  | { type: 'manual-review'; pageIndex: number; value: boolean }
  | { type: 'reset' };

export const initialProcessingState: ProcessingState = { pages: [] };

const fresh = (): PageScanState => ({
  status: 'queued',
  stage: '',
  progress: 0,
  candidates: [],
  summary: null,
  error: null,
  manualReview: false,
});

function patch(state: ProcessingState, i: number, p: Partial<PageScanState>): ProcessingState {
  const prev = state.pages[i];
  if (!prev) return state;
  const pages = state.pages.slice();
  pages[i] = { ...prev, ...p };
  return { pages };
}

export function processingReducer(state: ProcessingState, action: ProcessingAction): ProcessingState {
  switch (action.type) {
    case 'init':
      return { pages: Array.from({ length: action.pageCount }, fresh) };
    case 'page-started':
      return patch(state, action.pageIndex, { ...fresh(), status: 'scanning' });
    case 'page-progress': {
      const prev = state.pages[action.pageIndex];
      if (!prev || prev.status !== 'scanning') return state;
      return patch(state, action.pageIndex, { stage: action.stage, progress: action.progress });
    }
    case 'page-done':
      return patch(state, action.pageIndex, {
        status: 'done',
        stage: '',
        progress: 1,
        candidates: action.candidates,
        summary: action.summary,
        error: null,
        manualReview: false,
      });
    case 'replace-candidates': {
      let changed = false;
      const pages = state.pages.map((p, i) => {
        const c = action.byPage.get(i);
        if (!c || p.status !== 'done') return p;
        changed = true;
        return { ...p, candidates: c };
      });
      return changed ? { pages } : state;
    }
    case 'page-failed':
      return patch(state, action.pageIndex, {
        status: 'failed',
        stage: '',
        progress: 0,
        candidates: [],
        summary: null,
        error: action.message,
      });
    case 'cancelled':
      return {
        pages: state.pages.map((p) =>
          p.status === 'queued' || p.status === 'scanning' ? { ...p, status: 'cancelled', stage: '', progress: 0 } : p,
        ),
      };
    case 'retry': {
      let next = state;
      for (const i of action.pageIndexes) {
        const p = next.pages[i];
        if (p && (p.status === 'failed' || p.status === 'cancelled')) next = patch(next, i, fresh());
      }
      return next;
    }
    case 'manual-review': {
      const p = state.pages[action.pageIndex];
      if (!p || (p.status !== 'failed' && p.status !== 'cancelled')) return state;
      return patch(state, action.pageIndex, { manualReview: action.value });
    }
    case 'reset':
      return initialProcessingState;
  }
}

export interface ScanSummary {
  total: number;
  done: number;
  failed: number;
  cancelled: number;
  queued: number;
  scanning: number;
  /** Page currently being scanned (zero-based), if any. */
  activePage: number | null;
  /** True while any page is queued or scanning. */
  inProgress: boolean;
  /** Every page was scanned successfully. */
  complete: boolean;
  /**
   * Every page is either scanned or explicitly marked for manual review, so the
   * document-wide approval may be given.
   */
  resolved: boolean;
  /** Failed/cancelled pages not yet resolved by the user. */
  unresolvedPages: number[];
  candidateCount: number;
}

export function summarizeProcessing(state: ProcessingState): ScanSummary {
  const s: ScanSummary = {
    total: state.pages.length,
    done: 0,
    failed: 0,
    cancelled: 0,
    queued: 0,
    scanning: 0,
    activePage: null,
    inProgress: false,
    complete: false,
    resolved: false,
    unresolvedPages: [],
    candidateCount: 0,
  };
  state.pages.forEach((p, i) => {
    if (p.status === 'done') s.done++;
    else if (p.status === 'failed') s.failed++;
    else if (p.status === 'cancelled') s.cancelled++;
    else if (p.status === 'queued') s.queued++;
    else if (p.status === 'scanning') {
      s.scanning++;
      s.activePage = i;
    }
    if ((p.status === 'failed' || p.status === 'cancelled') && !p.manualReview) s.unresolvedPages.push(i);
    s.candidateCount += p.candidates.length;
  });
  s.inProgress = s.queued + s.scanning > 0;
  s.complete = s.total > 0 && s.done === s.total;
  s.resolved = s.total > 0 && !s.inProgress && s.unresolvedPages.length === 0;
  return s;
}
