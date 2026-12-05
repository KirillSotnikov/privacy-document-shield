/**
 * M5 Review (partial, W4-08): mask list, explicit approval and invalidation.
 *
 * Masks are user-controlled selections in the editor. They change no file by
 * themselves. Export (sanitizer → fresh PDF → validator) is allowed only for
 * the exact mask revision the user approved.
 */
import type { Candidate, Mask, NormalizedRect } from '../../types/contracts';
import { clampNormalizedRect } from '../renderer/geometry';

export type ApprovalStatus = 'not-approved' | 'approved' | 'invalidated';

export interface ReviewState {
  masks: Mask[];
  /** Increments on every mask change. */
  revision: number;
  approval: ApprovalStatus;
  /** Revision that was approved (only meaningful while approval === 'approved'). */
  approvedRevision: number | null;
  nextId: number;
}

export type ReviewAction =
  | { type: 'add-from-candidate'; candidate: Candidate }
  | { type: 'add-manual'; pageIndex: number; region?: NormalizedRect }
  | { type: 'update'; id: string; region: NormalizedRect }
  | { type: 'delete'; id: string }
  | { type: 'approve' }
  | { type: 'reset' };

export const initialReviewState: ReviewState = {
  masks: [],
  revision: 0,
  approval: 'not-approved',
  approvedRevision: null,
  nextId: 1,
};

export const DEFAULT_MANUAL_REGION: NormalizedRect = { x: 0.35, y: 0.45, w: 0.3, h: 0.05 };

function changed(state: ReviewState, masks: Mask[], nextId = state.nextId): ReviewState {
  return {
    masks,
    nextId,
    revision: state.revision + 1,
    // Any edit after approval invalidates it; approval must be given again.
    approval: state.approval === 'approved' ? 'invalidated' : state.approval,
    approvedRevision: null,
  };
}

export function reviewReducer(state: ReviewState, action: ReviewAction): ReviewState {
  switch (action.type) {
    case 'add-from-candidate': {
      const c = action.candidate;
      if (state.masks.some((m) => m.candidateId === c.id)) return state;
      const mask: Mask = {
        id: `m${state.nextId}`,
        pageIndex: c.pageIndex,
        region: clampNormalizedRect(c.region),
        source: 'candidate',
        candidateId: c.id,
        category: c.category,
      };
      return changed(state, [...state.masks, mask], state.nextId + 1);
    }
    case 'add-manual': {
      const mask: Mask = {
        id: `m${state.nextId}`,
        pageIndex: action.pageIndex,
        region: clampNormalizedRect(action.region ?? DEFAULT_MANUAL_REGION),
        source: 'manual',
      };
      return changed(state, [...state.masks, mask], state.nextId + 1);
    }
    case 'update': {
      const idx = state.masks.findIndex((m) => m.id === action.id);
      if (idx < 0) return state;
      const region = clampNormalizedRect(action.region);
      const prev = state.masks[idx]!;
      const same = (['x', 'y', 'w', 'h'] as const).every((k) => prev.region[k] === region[k]);
      if (same) return state;
      const masks = state.masks.slice();
      masks[idx] = { ...prev, region };
      return changed(state, masks);
    }
    case 'delete': {
      if (!state.masks.some((m) => m.id === action.id)) return state;
      return changed(state, state.masks.filter((m) => m.id !== action.id));
    }
    case 'approve': {
      if (state.masks.length === 0) return state;
      return { ...state, approval: 'approved', approvedRevision: state.revision };
    }
    case 'reset':
      return initialReviewState;
  }
}

export interface ExportGate {
  available: boolean;
  reason: string;
}

/** Export gate: open only when the current mask revision is explicitly approved. */
export function exportGate(state: ReviewState): ExportGate {
  if (state.masks.length === 0) {
    return { available: false, reason: 'Add at least one mask and approve it to enable export.' };
  }
  if (state.approval === 'invalidated') {
    return { available: false, reason: 'Masks changed after approval. Approve again to enable export.' };
  }
  if (state.approval !== 'approved' || state.approvedRevision !== state.revision) {
    return { available: false, reason: 'Approve the current masks to enable export.' };
  }
  return { available: true, reason: 'Approved masks will be burned into a new image-only PDF, then checked.' };
}
