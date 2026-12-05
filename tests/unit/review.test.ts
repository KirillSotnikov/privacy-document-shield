import { describe, expect, it } from 'vitest';
import { exportGate, initialReviewState, reviewReducer, type ReviewAction, type ReviewState } from '../../src/modules/review/review';
import type { Candidate } from '../../src/types/contracts';

const cand: Candidate = {
  id: 'p0-l1-c0',
  category: 'email',
  pageIndex: 0,
  region: { x: 0.34, y: 0.35, w: 0.3, h: 0.03 },
  pixelBox: { x0: 1, y0: 1, x1: 2, y1: 2 },
  spanIds: ['p0-l1-w1'],
  text: 'x',
  minOcrConfidence: 90,
  rule: 'email:basic',
};
const run = (actions: ReviewAction[], s: ReviewState = initialReviewState) => actions.reduce(reviewReducer, s);

describe('review reducer', () => {
  it('adds masks from candidates (once) and manually', () => {
    const s = run([{ type: 'add-from-candidate', candidate: cand }, { type: 'add-from-candidate', candidate: cand }, { type: 'add-manual', pageIndex: 1 }]);
    expect(s.masks.map((m) => [m.id, m.source, m.pageIndex])).toEqual([
      ['m1', 'candidate', 0],
      ['m2', 'manual', 1],
    ]);
    expect(s.masks[0]!.region).toEqual(cand.region);
  });
  it('requires at least one mask to approve', () => {
    expect(run([{ type: 'approve' }]).approval).toBe('not-approved');
  });
  it('approve then edit/move invalidates approval', () => {
    let s = run([{ type: 'add-manual', pageIndex: 0 }, { type: 'approve' }]);
    expect(s.approval).toBe('approved');
    expect(s.approvedRevision).toBe(s.revision);
    s = reviewReducer(s, { type: 'update', id: 'm1', region: { x: 0.1, y: 0.1, w: 0.2, h: 0.05 } });
    expect(s.approval).toBe('invalidated');
    expect(s.approvedRevision).toBeNull();
    s = reviewReducer(s, { type: 'approve' });
    expect(s.approval).toBe('approved');
  });
  it('approve then add or delete invalidates approval', () => {
    const approved = run([{ type: 'add-manual', pageIndex: 0 }, { type: 'approve' }]);
    expect(reviewReducer(approved, { type: 'add-manual', pageIndex: 0 }).approval).toBe('invalidated');
    expect(reviewReducer(approved, { type: 'delete', id: 'm1' }).approval).toBe('invalidated');
  });
  it('no-op edits do not change revision or approval', () => {
    const approved = run([{ type: 'add-manual', pageIndex: 0 }, { type: 'approve' }]);
    const same = reviewReducer(approved, { type: 'update', id: 'm1', region: { ...approved.masks[0]!.region } });
    expect(same).toBe(approved);
    expect(reviewReducer(approved, { type: 'delete', id: 'nope' })).toBe(approved);
  });
  it('clamps edited regions to the page', () => {
    const s = run([{ type: 'add-manual', pageIndex: 0 }, { type: 'update', id: 'm1', region: { x: 0.95, y: -1, w: 0.3, h: 0.05 } }]);
    expect(s.masks[0]!.region).toEqual({ x: 0.7, y: 0, w: 0.3, h: 0.05 });
  });
  it('reset clears everything', () => {
    expect(run([{ type: 'add-manual', pageIndex: 0 }, { type: 'approve' }, { type: 'reset' }])).toEqual(initialReviewState);
  });
  it('export gate opens only for the currently approved revision', () => {
    expect(exportGate(initialReviewState).available).toBe(false);
    const unapproved = run([{ type: 'add-manual', pageIndex: 0 }]);
    expect(exportGate(unapproved)).toEqual({ available: false, reason: 'Approve the current masks to enable export.' });
    const approved = reviewReducer(unapproved, { type: 'approve' });
    expect(exportGate(approved).available).toBe(true);
    const edited = reviewReducer(approved, { type: 'update', id: 'm1', region: { x: 0.1, y: 0.1, w: 0.1, h: 0.1 } });
    expect(exportGate(edited)).toEqual({ available: false, reason: 'Masks changed after approval. Approve again to enable export.' });
    const deletedAll = reviewReducer(approved, { type: 'delete', id: 'm1' });
    expect(exportGate(deletedAll).available).toBe(false);
  });
});
