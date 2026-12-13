/**
 * ReDoS / resource guard: every pattern recognizer and the label matcher must
 * stay fast on adversarial inputs (long runs of the characters their classes
 * accept, near-misses, separators). Budget is generous for CI noise but far
 * below what catastrophic backtracking would take.
 */
import { describe, expect, it } from 'vitest';
import { buildTextPage, createEngine, DEFAULT_RECOGNIZERS } from '../../src/modules/detection';
import { labelAtStart } from '../../src/modules/detection/dictionaries/labelIndex';
import { stubPage } from '../helpers/ocrStub';

const ADVERSARIAL = [
  'a'.repeat(400) + '@',
  'a.'.repeat(200) + '@' + 'b.'.repeat(100),
  '1 '.repeat(200),
  '1-'.repeat(200),
  '9'.repeat(400),
  'A'.repeat(400),
  'A1'.repeat(200),
  ':'.repeat(300) + 'g',
  '1:'.repeat(200),
  'eyJ' + 'a'.repeat(450) + '.',
  'x'.repeat(300) + '=' + 'y'.repeat(200),
  '<'.repeat(500),
  'Mr '.repeat(150),
  '12 Main '.repeat(60),
  'http://' + 'a.'.repeat(200),
  '-----BEGIN ' + 'A'.repeat(400),
];

/** One long token per page (tokens are capped at 512 chars by the TextPage). */
const pageOf = (text: string) => stubPage([{ y: 10, words: text.split(' ').filter(Boolean).map((t, i) => ({ text: t, x0: 10 + i * 30, width: 20 })) }], { width: 20000, height: 200 });

describe('pattern safety', () => {
  it.each(ADVERSARIAL.map((s, i) => [i, s] as const))('input #%i finishes quickly for every recognizer', (_i, s) => {
    const page = buildTextPage(pageOf(s));
    for (const r of DEFAULT_RECOGNIZERS) {
      const t0 = performance.now();
      r.find(page);
      const ms = performance.now() - t0;
      expect(ms, `${r.id}`).toBeLessThan(250);
    }
  });

  it('label matcher is fast on long non-label text', () => {
    const t0 = performance.now();
    for (let i = 0; i < 2000; i++) labelAtStart('zzzz '.repeat(20));
    expect(performance.now() - t0).toBeLessThan(1500);
  });

  it('a dense page of 3,000 tokens is analysed in bounded time', () => {
    const words = Array.from({ length: 3000 }, (_, i) => ['Name:', 'Alex', 'Example', 'Phone:', '(202)', '555-0142', 'Ref', String(100000 + i)][i % 8]!);
    const lines = Array.from({ length: 150 }, (_, li) => ({ y: 10 + li * 50, words: words.slice(li * 20, li * 20 + 20).map((t, i) => ({ text: t, x0: 10 + i * 110, width: 100 })) }));
    const page = buildTextPage(stubPage(lines, { width: 2400, height: 8000 }));
    const t0 = performance.now();
    createEngine().analyzePage(page);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});
