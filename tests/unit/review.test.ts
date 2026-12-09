/**
 * Review model: draft redactions from suggestions, selection, manual
 * redactions, undo/redo (with system additions rebased), deduplication, and
 * document-wide approval bound to the exact redaction set.
 */
import { describe, expect, it } from 'vitest';
import {
  HISTORY_LIMIT,
  approvalStatus,
  exportGate,
  initialReviewState,
  reviewCounts,
  reviewReducer,
  sameRegion,
  selectedMasks,
  type ReviewAction,
  type ReviewState,
} from '../../src/modules/review/review';
import type { Candidate, NormalizedRect } from '../../src/types/contracts';
import type { EntityType } from '../../src/modules/detection/catalog';

type Kind = 'email' | 'phone' | 'date';
const ENTITY: Record<Kind, EntityType> = { email: 'EMAIL_ADDRESS', phone: 'PHONE_NUMBER', date: 'DATE_OF_BIRTH' };
let n = 0;
function cand(kind: Kind, pageIndex: number, region: NormalizedRect, id = `c${++n}`, over: Partial<Candidate> = {}): Candidate {
  return {
    id,
    entityType: ENTITY[kind],
    category: kind === 'date' ? 'personal' : 'contact',
    label: kind,
    pageIndex,
    region,
    regions: [region],
    pixelBox: { x0: 1, y0: 1, x1: 2, y1: 2 },
    spanIds: [],
    text: 'synthetic',
    minOcrConfidence: 90,
    recognizerId: `test.${kind}`,
    recognizerVersion: '1.0.0',
    methods: ['pattern'],
    confidence: 'high',
    score: 0.9,
    geometry: 'reliable',
    evidence: [],
    secret: false,
    defaultSelected: true,
    ...over,
  };
}
const R = (x: number, y: number, w = 0.2, h = 0.03): NormalizedRect => ({ x, y, w, h });
const run = (actions: ReviewAction[], s: ReviewState = initialReviewState) => actions.reduce(reviewReducer, s);
const SCAN_OK = { inProgress: false, resolved: true };

const email1 = cand('email', 0, R(0.3, 0.3), 'p0-email');
const phone1 = cand('phone', 0, R(0.3, 0.4), 'p0-phone');
const email2 = cand('email', 1, R(0.3, 0.3), 'p1-email');
const date2 = cand('date', 1, R(0.3, 0.5), 'p1-date');

describe('suggestions become selected draft redactions', () => {
  it('adds every candidate as a selected suggestion, associated with its page', () => {
    const s = run([{ type: 'add-suggestions', candidates: [email1, phone1] }, { type: 'add-suggestions', candidates: [email2, date2] }]);
    expect(s.redactions.map((r) => [r.source, r.pageIndex, r.entityTypes[0], r.selected])).toEqual([
      ['candidate', 0, 'EMAIL_ADDRESS', true],
      ['candidate', 0, 'PHONE_NUMBER', true],
      ['candidate', 1, 'EMAIL_ADDRESS', true],
      ['candidate', 1, 'DATE_OF_BIRTH', true],
    ]);
    expect(reviewCounts(s)).toMatchObject({ suggestions: 4, selectedSuggestions: 4, manual: 0, pagesWithRedactions: [0, 1] });
  });
  it('is idempotent: the same candidates added twice do not duplicate', () => {
    const once = run([{ type: 'add-suggestions', candidates: [email1] }]);
    expect(reviewReducer(once, { type: 'add-suggestions', candidates: [email1] })).toBe(once);
  });
  it('merges overlapping candidates for the same value into one redaction', () => {
    const dup = cand('date', 0, R(0.31, 0.301, 0.18, 0.03));
    const s = run([{ type: 'add-suggestions', candidates: [email1, dup] }]);
    expect(s.redactions).toHaveLength(1);
    const r = s.redactions[0]!;
    expect(r.entityTypes).toEqual(['EMAIL_ADDRESS', 'DATE_OF_BIRTH']);
    expect(r.candidateIds).toEqual(['p0-email', dup.id]);
    // Union covers both detected regions.
    expect(r.region.x).toBeCloseTo(0.3);
    expect(r.region.x + r.region.w).toBeCloseTo(0.5);
  });
  it('does not merge identical regions on different pages or clearly separate regions', () => {
    expect(sameRegion(R(0.3, 0.3), R(0.3, 0.6))).toBe(false);
    const s = run([{ type: 'add-suggestions', candidates: [email1, email2, phone1] }]);
    expect(s.redactions).toHaveLength(3);
  });
});

describe('selection', () => {
  const base = run([{ type: 'add-suggestions', candidates: [email1, phone1, email2, date2] }]);
  const id = (c: Candidate) => base.redactions.find((r) => r.candidateIds.includes(c.id))!.id;

  it('deselects and restores individual suggestions; deselected ones are kept', () => {
    const off = reviewReducer(base, { type: 'set-selected', ids: [id(phone1)], selected: false });
    expect(off.redactions).toHaveLength(4);
    expect(off.redactions.find((r) => r.id === id(phone1))!.selected).toBe(false);
    expect(selectedMasks(off).map((m) => m.id)).not.toContain(id(phone1));
    const on = reviewReducer(off, { type: 'set-selected', ids: [id(phone1)], selected: true });
    expect(selectedMasks(on)).toHaveLength(4);
  });
  it('category-level selection works across pages', () => {
    const emails = base.redactions.filter((r) => r.entityTypes[0] === 'EMAIL_ADDRESS').map((r) => r.id);
    const s = reviewReducer(base, { type: 'set-selected', ids: emails, selected: false });
    expect(s.redactions.filter((r) => !r.selected).map((r) => r.pageIndex).sort()).toEqual([0, 1]);
    expect(reviewCounts(s).selectedSuggestions).toBe(2);
  });
  it('"remove" on a suggestion deselects it instead of deleting it', () => {
    const s = reviewReducer(base, { type: 'remove', id: id(email1) });
    expect(s.redactions).toHaveLength(4);
    expect(s.redactions.find((r) => r.id === id(email1))!.selected).toBe(false);
  });
  it('clearing all suggestions keeps unrelated manual redactions', () => {
    let s = reviewReducer(base, { type: 'add-manual', pageIndex: 1, region: R(0.1, 0.8) });
    s = reviewReducer(s, { type: 'set-selected', ids: s.redactions.map((r) => r.id), selected: false });
    expect(selectedMasks(s).map((m) => m.source)).toEqual(['manual']);
    expect(reviewCounts(s)).toMatchObject({ selectedSuggestions: 0, manual: 1, selectedTotal: 1, pagesWithRedactions: [1] });
  });
  it('no-op selection changes do not create a revision', () => {
    expect(reviewReducer(base, { type: 'set-selected', ids: [id(email1)], selected: true })).toBe(base);
  });
});

describe('manual redactions and geometry', () => {
  it('creates, moves/resizes and deletes manual redactions; regions are clamped to the page', () => {
    let s = run([{ type: 'add-manual', pageIndex: 2, region: R(0.9, 0.9, 0.3, 0.2) }]);
    expect(s.redactions[0]).toMatchObject({ id: 'm1', source: 'manual', pageIndex: 2, selected: true });
    const r = s.redactions[0]!.region;
    expect(r.x + r.w).toBeLessThanOrEqual(1);
    expect(r.y + r.h).toBeLessThanOrEqual(1);
    s = reviewReducer(s, { type: 'update', id: 'm1', region: R(0.1, 0.1, 0.4, 0.1) });
    expect(s.redactions[0]!.region).toEqual(R(0.1, 0.1, 0.4, 0.1));
    s = reviewReducer(s, { type: 'remove', id: 'm1' });
    expect(s.redactions).toEqual([]);
  });
  it('adjusting a suggestion marks it adjusted and keeps it out of later merges', () => {
    let s = run([{ type: 'add-suggestions', candidates: [email1] }]);
    s = reviewReducer(s, { type: 'update', id: s.redactions[0]!.id, region: R(0.32, 0.3) });
    expect(s.redactions[0]!.adjusted).toBe(true);
    s = reviewReducer(s, { type: 'add-suggestions', candidates: [cand('date', 0, R(0.32, 0.3))] });
    expect(s.redactions).toHaveLength(2);
  });
  it('stored regions are page fractions: the same values regardless of display size', () => {
    const s = run([{ type: 'add-manual', pageIndex: 0, region: R(0.25, 0.5, 0.25, 0.05) }]);
    expect(selectedMasks(s)[0]!.region).toEqual({ x: 0.25, y: 0.5, w: 0.25, h: 0.05 });
  });
});

describe('undo / redo', () => {
  it('restores the expected state for add, move, select and bulk operations', () => {
    const s0 = run([{ type: 'add-suggestions', candidates: [email1, phone1] }]);
    const sIds = s0.redactions.map((r) => r.id);
    const s1 = reviewReducer(s0, { type: 'add-manual', pageIndex: 0, region: R(0.1, 0.1) });
    const s2 = reviewReducer(s1, { type: 'update', id: 'm3', region: R(0.2, 0.2) });
    const s3 = reviewReducer(s2, { type: 'set-selected', ids: sIds, selected: false });
    const u1 = reviewReducer(s3, { type: 'undo' });
    expect(u1.redactions).toEqual(s2.redactions);
    const u2 = reviewReducer(u1, { type: 'undo' });
    expect(u2.redactions).toEqual(s1.redactions);
    const u3 = reviewReducer(u2, { type: 'undo' });
    expect(u3.redactions).toEqual(s0.redactions);
    expect(reviewReducer(u3, { type: 'undo' })).toBe(u3); // suggestions from OCR are not user history
    const r1 = reviewReducer(reviewReducer(u3, { type: 'redo' }), { type: 'redo' });
    expect(r1.redactions).toEqual(s2.redactions);
  });
  it('a new edit clears the redo stack', () => {
    let s = run([{ type: 'add-manual', pageIndex: 0, region: R(0.1, 0.1) }, { type: 'undo' }]);
    expect(s.future).toHaveLength(1);
    s = reviewReducer(s, { type: 'add-manual', pageIndex: 0, region: R(0.5, 0.5) });
    expect(s.future).toHaveLength(0);
  });
  it('suggestions arriving later are rebased into history, so undo never drops them', () => {
    let s = run([{ type: 'add-suggestions', candidates: [email1] }]);
    s = reviewReducer(s, { type: 'add-manual', pageIndex: 0, region: R(0.1, 0.9) });
    s = reviewReducer(s, { type: 'add-suggestions', candidates: [email2] }); // page 2 finished scanning
    s = reviewReducer(s, { type: 'undo' }); // undo the manual redaction
    expect(s.redactions.map((r) => r.candidateIds[0] ?? r.source)).toEqual(['p0-email', 'p1-email']);
    s = reviewReducer(s, { type: 'redo' });
    expect(s.redactions.map((r) => r.candidateIds[0] ?? r.source).sort()).toEqual(['manual', 'p0-email', 'p1-email']);
  });
  it('keeps at most HISTORY_LIMIT steps (memory only)', () => {
    let s = initialReviewState;
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) s = reviewReducer(s, { type: 'add-manual', pageIndex: 0, region: R(0.1, 0.1) });
    expect(s.past).toHaveLength(HISTORY_LIMIT);
  });
});

describe('document-wide approval', () => {
  const approved = () =>
    run([
      { type: 'add-suggestions', candidates: [email1, phone1] },
      { type: 'add-manual', pageIndex: 0, region: R(0.1, 0.1) },
      { type: 'approve' },
    ]);

  it('requires at least one selected redaction', () => {
    expect(approvalStatus(run([{ type: 'approve' }]))).toBe('not-approved');
    const allOff = run([{ type: 'add-suggestions', candidates: [email1] }]);
    const off = reviewReducer(allOff, { type: 'set-selected', ids: [allOff.redactions[0]!.id], selected: false });
    expect(approvalStatus(reviewReducer(off, { type: 'approve' }))).toBe('not-approved');
  });

  const changes: [string, (s: ReviewState) => ReviewAction][] = [
    ['adding a manual redaction', () => ({ type: 'add-manual', pageIndex: 0, region: R(0.6, 0.6) })],
    ['removing a manual redaction', () => ({ type: 'remove', id: 'm3' })],
    ['moving/resizing a redaction', () => ({ type: 'update', id: 'm3', region: R(0.15, 0.1) })],
    ['deselecting a suggestion', (s) => ({ type: 'set-selected', ids: [s.redactions[0]!.id], selected: false })],
    ['new OCR suggestions', () => ({ type: 'add-suggestions', candidates: [email2] })],
    ['undo', () => ({ type: 'undo' })],
  ];
  for (const [what, action] of changes) {
    it(`is invalidated by ${what}`, () => {
      const a = approved();
      expect(approvalStatus(a)).toBe('approved');
      expect(exportGate(a, SCAN_OK).available).toBe(true);
      const b = reviewReducer(a, action(a));
      expect(approvalStatus(b)).toBe('invalidated');
      expect(exportGate(b, SCAN_OK)).toEqual({
        available: false,
        reason: 'Redactions changed after you confirmed them. Review and confirm again.',
      });
      expect(approvalStatus(reviewReducer(b, { type: 'approve' }))).toBe('approved');
    });
  }
  it('redo after undo also invalidates', () => {
    const a = reviewReducer(reviewReducer(approved(), { type: 'undo' }), { type: 'approve' });
    expect(approvalStatus(reviewReducer(a, { type: 'redo' }))).toBe('invalidated');
  });
  it('unticking the confirmation revokes it', () => {
    const s = reviewReducer(approved(), { type: 'revoke-approval' });
    expect(approvalStatus(s)).toBe('not-approved');
    expect(exportGate(s, SCAN_OK).available).toBe(false);
  });
  it('no-op edits keep the approval', () => {
    const a = approved();
    expect(reviewReducer(a, { type: 'update', id: 'm3', region: { ...a.redactions[2]!.region } })).toBe(a);
    expect(reviewReducer(a, { type: 'remove', id: 'nope' })).toBe(a);
  });
  it('reset clears everything', () => {
    expect(reviewReducer(approved(), { type: 'reset' })).toEqual(initialReviewState);
  });
});

describe('export gate', () => {
  const ready = run([{ type: 'add-manual', pageIndex: 0, region: R(0.1, 0.1) }, { type: 'approve' }]);
  it('is closed while scanning or with unresolved pages, even when approved', () => {
    expect(exportGate(ready, { inProgress: true, resolved: false }).reason).toBe('Wait until every page has been scanned.');
    expect(exportGate(ready, { inProgress: false, resolved: false }).reason).toMatch(/not scanned/);
  });
  it('requires a selected redaction and a current approval', () => {
    expect(exportGate(initialReviewState, SCAN_OK).reason).toBe('Select or draw at least one redaction to export.');
    const unapproved = run([{ type: 'add-manual', pageIndex: 0, region: R(0.1, 0.1) }]);
    expect(exportGate(unapproved, SCAN_OK).reason).toBe('Confirm that you have reviewed the redactions.');
    expect(exportGate(ready, SCAN_OK).available).toBe(true);
  });
  it('selected masks carry the exact regions and pages for the exporter', () => {
    const s = run([{ type: 'add-suggestions', candidates: [email2] }, { type: 'add-manual', pageIndex: 0, region: R(0.1, 0.1) }]);
    expect(selectedMasks(s)).toEqual([
      { id: 's1', pageIndex: 1, region: email2.region, source: 'candidate', candidateId: 'p1-email', entityType: 'EMAIL_ADDRESS' },
      { id: 'm2', pageIndex: 0, region: R(0.1, 0.1), source: 'manual' },
    ]);
  });
});

describe('engine defaults, profile changes and search results', () => {
  const low = cand('date', 0, R(0.3, 0.7), 'p0-low', { confidence: 'low', defaultSelected: false });
  const med = cand('phone', 0, R(0.3, 0.8), 'p0-med', { confidence: 'medium', defaultSelected: false });

  it('suggestions start selected only when the candidate says so', () => {
    const s = run([{ type: 'add-suggestions', candidates: [email1, low, med] }]);
    expect(s.redactions.map((r) => r.selected)).toEqual([true, false, false]);
    expect(reviewCounts(s)).toMatchObject({ suggestions: 3, selectedSuggestions: 1 });
  });

  it('replace-suggestions applies new defaults, keeps user choices, adjusted boxes and manual redactions, and invalidates approval', () => {
    let s = run([{ type: 'add-suggestions', candidates: [email1, phone1, med] }, { type: 'add-manual', pageIndex: 0, region: R(0.6, 0.1) }]);
    const idOf = (cid: string) => s.redactions.find((r) => r.candidateIds.includes(cid))!.id;
    s = reviewReducer(s, { type: 'set-selected', ids: [idOf('p0-phone')], selected: false }); // explicit user choice
    s = reviewReducer(s, { type: 'approve' });
    expect(approvalStatus(s)).toBe('approved');
    const emailId = idOf('p0-email');
    // New profile: everything selected by default, the medium phone now pre-selected.
    const next = [email1, { ...phone1, defaultSelected: true }, { ...med, defaultSelected: true }];
    const r = reviewReducer(s, { type: 'replace-suggestions', candidates: next });
    expect(r.redactions.find((x) => x.candidateIds.includes('p0-email'))!.id).toBe(emailId); // id kept
    expect(r.redactions.find((x) => x.candidateIds.includes('p0-phone'))!.selected).toBe(false); // user choice kept
    expect(r.redactions.find((x) => x.candidateIds.includes('p0-med'))!.selected).toBe(true); // new default
    expect(r.redactions.filter((x) => x.source === 'manual')).toHaveLength(1);
    expect(approvalStatus(r)).toBe('invalidated');
    expect(r.past).toEqual([]);
  });

  it('replace-suggestions removes suggestions that are no longer produced, except search results', () => {
    const search = cand('email', 0, R(0.1, 0.9), 'search-1', { entityType: 'CUSTOM_TEXT', category: 'custom' });
    let s = run([{ type: 'add-suggestions', candidates: [email1, phone1] }, { type: 'add-search-results', candidates: [search] }]);
    s = reviewReducer(s, { type: 'replace-suggestions', candidates: [email1] });
    expect(s.redactions.flatMap((r) => r.candidateIds).sort()).toEqual(['p0-email', 'search-1']);
  });

  it('is a no-op when nothing changes', () => {
    const s = run([{ type: 'add-suggestions', candidates: [email1, phone1] }]);
    expect(reviewReducer(s, { type: 'replace-suggestions', candidates: [email1, phone1] })).toBe(s);
  });

  it('add-search-results selects matches (also over a deselected suggestion) and is undoable', () => {
    let s = run([{ type: 'add-suggestions', candidates: [med] }]);
    const over = cand('phone', 0, R(0.3, 0.8), 'search-2', { entityType: 'CUSTOM_TEXT', category: 'custom' });
    s = reviewReducer(s, { type: 'add-search-results', candidates: [over] });
    expect(s.redactions).toHaveLength(1);
    expect(s.redactions[0]!.selected).toBe(true);
    expect(reviewReducer(s, { type: 'undo' }).redactions[0]!.selected).toBe(false);
  });
});
