/**
 * M5 Review: draft redactions, undo/redo, and document-wide approval.
 *
 * Terminology (kept deliberately distinct in code and UI):
 *  - Candidate: a detector match (suggestion source). Never applied by itself.
 *  - Redaction (draft): a region in the editor. Suggestions start SELECTED, can
 *    be deselected (kept and restorable) and adjusted; manual redactions are
 *    drawn by the user. Drafts change no file.
 *  - Approval: the user's explicit confirmation of the exact current set of
 *    selected redactions (`approvedRevision === revision`). Any change to the
 *    redactions, including undo/redo and new suggestions from OCR, increments
 *    the revision and so invalidates the approval.
 *  - Export: allowed only while the approval matches (see exportGate), and the
 *    file is only offered after the mandatory output checks pass.
 *
 * Undo history is in memory only. Suggestions added by the scanner are system
 * changes: they are applied to the present AND rebased into every history
 * snapshot, so undo/redo never silently drops newly detected values.
 *
 * Suggestions start selected or not according to the candidate's
 * `defaultSelected` (confidence + entity policy + detection profile). A profile
 * change replaces the suggestion set (`replace-suggestions`): explicit user
 * choices, adjusted regions, search results and manual redactions are kept.
 */
import type { Candidate, Mask, MaskSource, NormalizedRect } from '../../types/contracts';
import type { EntityType } from '../detection/catalog';
import { clampNormalizedRect } from '../renderer/geometry';

export interface Redaction {
  id: string;
  pageIndex: number;
  region: NormalizedRect;
  source: MaskSource;
  /** Entity types covered by this region (suggestions only; several after a merge). */
  entityTypes: EntityType[];
  /** Candidates merged into this suggestion (suggestions only). */
  candidateIds: string[];
  /** Whether the region will be applied on export. Manual redactions are always selected. */
  selected: boolean;
  /** The user moved or resized a suggestion away from its detected region. */
  adjusted: boolean;
  /** The user explicitly selected or deselected this suggestion (kept across profile changes). */
  userSet?: boolean;
}

export type ApprovalStatus = 'not-approved' | 'approved' | 'invalidated';

export interface ReviewState {
  redactions: Redaction[];
  /** Increments on every change to `redactions`. */
  revision: number;
  /** Revision the user confirmed, or null. */
  approvedRevision: number | null;
  /** True after a confirmed set was changed (until the user confirms again). */
  approvalInvalidated: boolean;
  past: Redaction[][];
  future: Redaction[][];
  nextId: number;
}

export type ReviewAction =
  /** System: suggestions from a newly scanned page (deduplicated, idempotent). */
  | { type: 'add-suggestions'; candidates: readonly Candidate[] }
  /** User: add search matches as selected redactions (Find & Redact). Undoable. */
  | { type: 'add-search-results'; candidates: readonly Candidate[] }
  /** System: the detection profile changed — replace automatic suggestions (see header). */
  | { type: 'replace-suggestions'; candidates: readonly Candidate[] }
  | { type: 'set-selected'; ids: readonly string[]; selected: boolean }
  | { type: 'add-manual'; pageIndex: number; region: NormalizedRect }
  | { type: 'update'; id: string; region: NormalizedRect }
  /** Manual redactions are deleted; suggestions are deselected (kept, restorable). */
  | { type: 'remove'; id: string }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'approve' }
  /** The user unticks the confirmation. */
  | { type: 'revoke-approval' }
  | { type: 'reset' };

export const HISTORY_LIMIT = 100;

export const initialReviewState: ReviewState = {
  redactions: [],
  revision: 0,
  approvedRevision: null,
  approvalInvalidated: false,
  past: [],
  future: [],
  nextId: 1,
};

/* ------------------------------------------------------------------------ */
/* Deduplication                                                            */
/* ------------------------------------------------------------------------ */

const area = (r: NormalizedRect) => r.w * r.h;

function intersection(a: NormalizedRect, b: NormalizedRect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Two detected regions describe the same value when they overlap strongly:
 * intersection-over-union ≥ 0.5, or one lies (≥ 80 %) inside the other.
 */
export function sameRegion(a: NormalizedRect, b: NormalizedRect): boolean {
  const i = intersection(a, b);
  if (i === 0) return false;
  const iou = i / (area(a) + area(b) - i);
  return iou >= 0.5 || i / Math.min(area(a), area(b)) >= 0.8;
}

export function unionRect(a: NormalizedRect, b: NormalizedRect): NormalizedRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/**
 * Add candidates as selected suggestion redactions. Candidates already present
 * (by id) are skipped; a candidate overlapping an existing suggestion on the
 * same page is merged into it (region union, categories and ids recorded), so
 * one value never yields several redundant redactions.
 */
function mergeSuggestions(
  list: Redaction[],
  candidates: readonly Candidate[],
  nextId: number,
  /** Explicit user request (search results): matched regions are selected. */
  force = false,
): { list: Redaction[]; nextId: number } {
  const out = list.slice();
  const known = new Set(out.flatMap((r) => r.candidateIds));
  for (const c of candidates) {
    if (known.has(c.id)) {
      if (force) {
        const k = out.findIndex((r) => r.candidateIds.includes(c.id));
        if (k >= 0 && !out[k]!.selected) out[k] = { ...out[k]!, selected: true, userSet: true };
      }
      continue;
    }
    known.add(c.id);
    const region = clampNormalizedRect(c.region);
    const idx = out.findIndex(
      (r) => r.source === 'candidate' && r.pageIndex === c.pageIndex && !r.adjusted && sameRegion(r.region, region),
    );
    if (idx >= 0) {
      const r = out[idx]!;
      out[idx] = {
        ...r,
        region: clampNormalizedRect(unionRect(r.region, region)),
        entityTypes: r.entityTypes.includes(c.entityType) ? r.entityTypes : [...r.entityTypes, c.entityType],
        candidateIds: [...r.candidateIds, c.id],
        selected: force || r.selected || (c.defaultSelected && !r.userSet),
        ...(force ? { userSet: true } : {}),
      };
      continue;
    }
    out.push({
      id: `s${nextId++}`,
      pageIndex: c.pageIndex,
      region,
      source: 'candidate',
      entityTypes: [c.entityType],
      candidateIds: [c.id],
      selected: force || c.defaultSelected,
      adjusted: false,
      ...(force ? { userSet: true } : {}),
    });
  }
  return { list: out, nextId };
}

/**
 * Profile change: drop automatic suggestions the user has not adjusted and
 * re-add the new candidates. A candidate that was already listed keeps its
 * redaction id and — if the user had toggled it — the user's selection.
 * Manual redactions, adjusted suggestions and search results are kept as is.
 */
function replaceSuggestions(
  list: Redaction[],
  candidates: readonly Candidate[],
  nextId: number,
): { list: Redaction[]; nextId: number } {
  const keep = (r: Redaction) => r.source === 'manual' || r.adjusted || r.entityTypes.includes('CUSTOM_TEXT');
  const kept = list.filter(keep);
  const previous = new Map<string, Redaction>();
  for (const r of list) if (!keep(r)) for (const id of r.candidateIds) previous.set(id, r);
  const keptIds = new Set(kept.flatMap((r) => r.candidateIds));
  const out = kept.slice();
  const reused = new Set<string>();
  const fresh: Candidate[] = [];
  for (const c of candidates) {
    if (keptIds.has(c.id)) continue;
    const old = previous.get(c.id);
    if (old && !reused.has(old.id)) {
      reused.add(old.id);
      out.push({
        ...old,
        region: clampNormalizedRect(c.region),
        entityTypes: [c.entityType],
        candidateIds: [c.id],
        selected: old.userSet ? old.selected : c.defaultSelected,
      });
    } else fresh.push(c);
  }
  const merged = mergeSuggestions(out, fresh, nextId);
  return { list: merged.list, nextId: merged.nextId };
}

/* ------------------------------------------------------------------------ */
/* Reducer                                                                  */
/* ------------------------------------------------------------------------ */

/** A user edit: recorded in undo history, clears redo, invalidates approval. */
function edit(state: ReviewState, redactions: Redaction[], nextId = state.nextId): ReviewState {
  return {
    ...state,
    redactions,
    nextId,
    revision: state.revision + 1,
    past: [...state.past, state.redactions].slice(-HISTORY_LIMIT),
    future: [],
    ...invalidate(state),
  };
}

function invalidate(state: ReviewState): Pick<ReviewState, 'approvedRevision' | 'approvalInvalidated'> {
  return { approvedRevision: null, approvalInvalidated: state.approvedRevision !== null || state.approvalInvalidated };
}

const sameRect = (a: NormalizedRect, b: NormalizedRect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

export function reviewReducer(state: ReviewState, action: ReviewAction): ReviewState {
  switch (action.type) {
    case 'add-suggestions': {
      const { list, nextId } = mergeSuggestions(state.redactions, action.candidates, state.nextId);
      if (nextId === state.nextId && list.every((r, i) => r === state.redactions[i])) return state;
      // Rebase the same additions into history snapshots. Ids are assigned
      // deterministically from the same counter, so a suggestion keeps its id.
      const rebase = (snap: Redaction[]) => mergeSuggestions(snap, action.candidates, state.nextId).list;
      return {
        ...state,
        redactions: list,
        nextId,
        revision: state.revision + 1,
        past: state.past.map(rebase),
        future: state.future.map(rebase),
        ...invalidate(state),
      };
    }
    case 'add-search-results': {
      const { list, nextId } = mergeSuggestions(state.redactions, action.candidates, state.nextId, true);
      if (nextId === state.nextId && list.every((r, i) => r === state.redactions[i])) return state;
      return edit(state, list, nextId);
    }
    case 'replace-suggestions': {
      const { list, nextId } = replaceSuggestions(state.redactions, action.candidates, state.nextId);
      const same =
        list.length === state.redactions.length &&
        list.every((r, i) => {
          const o = state.redactions[i]!;
          return r.id === o.id && r.selected === o.selected && sameRect(r.region, o.region) && r.candidateIds.join() === o.candidateIds.join();
        });
      if (same) return state;
      // History snapshots refer to the previous suggestion set; they are dropped.
      return { ...state, redactions: list, nextId, revision: state.revision + 1, past: [], future: [], ...invalidate(state) };
    }
    case 'set-selected': {
      const ids = new Set(action.ids);
      let changed = false;
      const list = state.redactions.map((r) => {
        if (!ids.has(r.id) || r.source !== 'candidate' || r.selected === action.selected) return r;
        changed = true;
        return { ...r, selected: action.selected, userSet: true };
      });
      return changed ? edit(state, list) : state;
    }
    case 'add-manual': {
      const r: Redaction = {
        id: `m${state.nextId}`,
        pageIndex: action.pageIndex,
        region: clampNormalizedRect(action.region),
        source: 'manual',
        entityTypes: [],
        candidateIds: [],
        selected: true,
        adjusted: false,
      };
      return edit(state, [...state.redactions, r], state.nextId + 1);
    }
    case 'update': {
      const idx = state.redactions.findIndex((r) => r.id === action.id);
      if (idx < 0) return state;
      const prev = state.redactions[idx]!;
      const region = clampNormalizedRect(action.region);
      if (sameRect(prev.region, region)) return state;
      const list = state.redactions.slice();
      list[idx] = { ...prev, region, adjusted: prev.source === 'candidate' ? true : prev.adjusted };
      return edit(state, list);
    }
    case 'remove': {
      const r = state.redactions.find((x) => x.id === action.id);
      if (!r) return state;
      if (r.source === 'candidate') return reviewReducer(state, { type: 'set-selected', ids: [r.id], selected: false });
      return edit(state, state.redactions.filter((x) => x.id !== action.id));
    }
    case 'undo': {
      const prev = state.past[state.past.length - 1];
      if (!prev) return state;
      return {
        ...state,
        redactions: prev,
        past: state.past.slice(0, -1),
        future: [state.redactions, ...state.future].slice(0, HISTORY_LIMIT),
        revision: state.revision + 1,
        ...invalidate(state),
      };
    }
    case 'redo': {
      const next = state.future[0];
      if (!next) return state;
      return {
        ...state,
        redactions: next,
        past: [...state.past, state.redactions].slice(-HISTORY_LIMIT),
        future: state.future.slice(1),
        revision: state.revision + 1,
        ...invalidate(state),
      };
    }
    case 'approve': {
      if (!state.redactions.some((r) => r.selected)) return state;
      return { ...state, approvedRevision: state.revision, approvalInvalidated: false };
    }
    case 'revoke-approval':
      if (state.approvedRevision === null && !state.approvalInvalidated) return state;
      return { ...state, approvedRevision: null, approvalInvalidated: false };
    case 'reset':
      return initialReviewState;
  }
}

/* ------------------------------------------------------------------------ */
/* Derived views                                                            */
/* ------------------------------------------------------------------------ */

export function approvalStatus(state: ReviewState): ApprovalStatus {
  if (state.approvedRevision !== null && state.approvedRevision === state.revision) return 'approved';
  return state.approvalInvalidated ? 'invalidated' : 'not-approved';
}

/** The exact regions that will be burned in on export (selected redactions only). */
export function selectedMasks(state: ReviewState): Mask[] {
  return state.redactions
    .filter((r) => r.selected)
    .map((r) => ({
      id: r.id,
      pageIndex: r.pageIndex,
      region: r.region,
      source: r.source,
      ...(r.source === 'candidate' ? { candidateId: r.candidateIds[0], entityType: r.entityTypes[0] } : {}),
    }));
}

export interface ReviewCounts {
  suggestions: number;
  selectedSuggestions: number;
  manual: number;
  selectedTotal: number;
  /** Zero-based pages that carry at least one selected redaction. */
  pagesWithRedactions: number[];
}

export function reviewCounts(state: ReviewState): ReviewCounts {
  const pages = new Set<number>();
  let suggestions = 0;
  let selectedSuggestions = 0;
  let manual = 0;
  for (const r of state.redactions) {
    if (r.source === 'candidate') {
      suggestions++;
      if (r.selected) selectedSuggestions++;
    } else manual++;
    if (r.selected) pages.add(r.pageIndex);
  }
  return {
    suggestions,
    selectedSuggestions,
    manual,
    selectedTotal: selectedSuggestions + manual,
    pagesWithRedactions: [...pages].sort((a, b) => a - b),
  };
}

export interface ExportGate {
  available: boolean;
  reason: string;
}

/**
 * Export gate: open only when scanning is resolved for every page, at least one
 * redaction is selected, and the current redaction set is explicitly approved.
 */
export function exportGate(state: ReviewState, scan: { inProgress: boolean; resolved: boolean }): ExportGate {
  if (scan.inProgress) return { available: false, reason: 'Wait until every page has been scanned.' };
  if (!scan.resolved) {
    return { available: false, reason: 'Some pages were not scanned. Retry them or mark them for manual review.' };
  }
  if (!state.redactions.some((r) => r.selected)) {
    return { available: false, reason: 'Select or draw at least one redaction to export.' };
  }
  const status = approvalStatus(state);
  if (status === 'invalidated') {
    return { available: false, reason: 'Redactions changed after you confirmed them. Review and confirm again.' };
  }
  if (status !== 'approved') return { available: false, reason: 'Confirm that you have reviewed the redactions.' };
  return { available: true, reason: 'Selected redactions will be burned into a new PDF, then checked.' };
}
