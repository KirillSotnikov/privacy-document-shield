import { describe, expect, it } from 'vitest';
import { buildLineText, CANDIDATE_PADDING_PX, detectCandidates, normalizeForMatching } from '../../src/modules/detection/detect';
import { isValidNormalizedRect } from '../../src/modules/renderer/geometry';
import { stubPage } from '../helpers/ocrStub';

// NOTE: all inputs here are STUB word layouts, not OCR output.

describe('buildLineText', () => {
  it('joins words with single spaces and records character ranges', () => {
    const page = stubPage([{ y: 0, words: [{ text: 'Phone:', x0: 0, width: 50 }, { text: '(202)', x0: 60, width: 40 }, { text: '555-0142', x0: 110, width: 80 }] }]);
    const { text, ranges } = buildLineText(page.words);
    expect(text).toBe('Phone: (202) 555-0142');
    expect(ranges.map((r) => text.slice(r.start, r.end))).toEqual(['Phone:', '(202)', '555-0142']);
  });
});

describe('normalizeForMatching', () => {
  it('maps dash look-alikes 1:1 and keeps length', () => {
    const s = '202–555—0142';
    expect(normalizeForMatching(s)).toBe('202-555-0142');
    expect(normalizeForMatching(s)).toHaveLength(s.length);
  });
});

describe('detectCandidates', () => {
  const page = stubPage([
    { y: 600, words: [{ text: 'Name:', x0: 200, width: 90 }, { text: 'Alex', x0: 525, width: 80 }, { text: 'Example', x0: 615, width: 140 }] },
    { y: 700, words: [{ text: 'Email:', x0: 200, width: 100 }, { text: 'alex@example.com', x0: 525, width: 460, conf: 88 }] },
    { y: 850, words: [{ text: 'Phone:', x0: 200, width: 110 }, { text: '(202)', x0: 525, width: 115, conf: 91 }, { text: '555-0142', x0: 655, width: 225, conf: 72 }] },
    { y: 1000, words: [{ text: 'Date', x0: 200, width: 70 }, { text: 'of', x0: 280, width: 30 }, { text: 'birth:', x0: 320, width: 90 }, { text: '1995-05-14', x0: 525, width: 265 }] },
    { y: 1150, words: [{ text: 'Invalid:', x0: 200, width: 120 }, { text: '1995-02-30', x0: 525, width: 265 }] },
  ]);
  const cands = detectCandidates(page);

  it('finds exactly the supported fields, not names or invalid dates', () => {
    expect(cands.map((c) => [c.category, c.text])).toEqual([
      ['email', 'alex@example.com'],
      ['phone', '(202) 555-0142'],
      ['date', '1995-05-14'],
    ]);
  });
  it('unions the boxes of a multi-token phone match on the same line', () => {
    const phone = cands.find((c) => c.category === 'phone')!;
    expect(phone.spanIds).toEqual(['p0-l2-w1', 'p0-l2-w2']);
    expect(phone.pixelBox).toEqual({ x0: 525, y0: 850, x1: 880, y1: 890 });
    expect(phone.minOcrConfidence).toBe(72);
  });
  it('does not include the label word in the region', () => {
    const email = cands.find((c) => c.category === 'email')!;
    expect(email.spanIds).toEqual(['p0-l1-w1']);
    expect(email.pixelBox.x0).toBe(525);
  });
  it('produces valid normalised regions with conservative padding', () => {
    for (const c of cands) {
      expect(isValidNormalizedRect(c.region)).toBe(true);
      expect(c.region.x).toBeCloseTo((c.pixelBox.x0 - CANDIDATE_PADDING_PX) / 1530, 6);
      expect(c.region.y).toBeCloseTo((c.pixelBox.y0 - CANDIDATE_PADDING_PX) / 1980, 6);
    }
  });
  it('keeps page association', () => {
    const p1 = stubPage([{ y: 10, words: [{ text: 'a@b.co', x0: 10, width: 60 }] }], { pageIndex: 1 });
    const [c] = detectCandidates(p1);
    expect(c!.pageIndex).toBe(1);
    expect(c!.id.startsWith('p1-')).toBe(true);
  });
  it('does not join values split across different lines', () => {
    const split = stubPage([
      { y: 100, words: [{ text: '(202)', x0: 10, width: 60 }] },
      { y: 200, words: [{ text: '555-0142', x0: 10, width: 90 }] },
    ]);
    expect(detectCandidates(split)).toEqual([]);
  });
  it('resolves overlapping matches on a line (longest wins)', () => {
    // The ISO date pattern also matches inside this email's local part.
    const p = stubPage([{ y: 10, words: [{ text: '1995-05-14@example.com', x0: 0, width: 400 }] }]);
    const c = detectCandidates(p);
    expect(c.map((x) => x.category)).toEqual(['email']);
  });
  it('matches OCR en dashes and reports the original OCR text', () => {
    const p = stubPage([{ y: 10, words: [{ text: '+1', x0: 0, width: 20 }, { text: '202\u2013555\u20130142', x0: 30, width: 200 }] }]);
    const c = detectCandidates(p);
    expect(c).toHaveLength(1);
    expect(c[0]!.category).toBe('phone');
    expect(c[0]!.text).toBe('+1 202\u2013555\u20130142');
  });
  it('returns no candidates for a page without words', () => {
    expect(detectCandidates(stubPage([]))).toEqual([]);
  });
  it('covers whole OCR words when a value is glued to a label (conservative)', () => {
    const p = stubPage([{ y: 10, words: [{ text: 'Email:alex@example.com', x0: 100, width: 500 }] }]);
    const [c] = detectCandidates(p);
    expect(c!.text).toBe('alex@example.com');
    expect(c!.pixelBox).toEqual({ x0: 100, y0: 10, x1: 600, y1: 50 });
  });
});
