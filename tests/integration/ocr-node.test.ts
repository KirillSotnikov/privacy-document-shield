/**
 * REAL OCR integration test (no mocks): tesseract.js (Node build) recognises
 * the synthetic fixtures using the locally installed English model, then the
 * app's own span conversion and detector run on that output.
 *
 * This is OCR evidence for the pipeline modules (spans → detection → geometry)
 * but NOT for the browser path; the browser path is covered by tests/e2e.
 * Expected values and regions come from the fixture manifest (test-side only).
 */
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorker, OEM, type Worker } from 'tesseract.js';
import { toOcrPageResult, type TesseractPageLike } from '../../src/modules/ocr/spans';
import { detectCandidates } from '../../src/modules/detection/detect';
import { readJpegDimensions, readPngDimensions } from '../../src/modules/intake/signature';
import type { BaselineCandidate as Candidate } from '../../src/types/contracts';
import { fixture, locationVerdict, makeSolidPng, readFixture, ROOT } from '../helpers/fixtures';

let worker: Worker;

beforeAll(async () => {
  worker = await createWorker('eng', OEM.LSTM_ONLY, {
    langPath: join(ROOT, 'node_modules/@tesseract.js-data/eng/4.0.0_best_int'),
    cacheMethod: 'none',
    gzip: true,
  });
});
afterAll(async () => {
  await worker?.terminate();
});

async function ocr(bytes: Buffer, width: number, height: number): Promise<Candidate[]> {
  const res = await worker.recognize(bytes, {}, { blocks: true, text: false });
  const page = toOcrPageResult(res.data as unknown as TesseractPageLike, 0, width, height, 0);
  expect(page.words.length).toBeGreaterThan(10); // actual spans were produced
  return detectCandidates(page);
}

function expectFixtureFields(name: string, cands: Candidate[]) {
  const fields = fixture(name).pages[0]!.fields;
  for (const f of fields) {
    const matches = cands.filter((c) => c.category === f.category && c.text.replace(/\s+/g, ' ') === f.value);
    expect(matches, `${name}: ${f.category}`).toHaveLength(1);
    const others = fields.filter((o) => o !== f).map((o) => o.expected_region_normalized);
    const v = locationVerdict(matches[0]!.region, f.expected_region_normalized, others);
    expect(v.center, `${name} ${f.category} centre inside expected region`).toBe(true);
    expect(v.insideFraction, `${name} ${f.category} inside fraction`).toBeGreaterThanOrEqual(0.5);
    expect(v.spill, `${name} ${f.category} spills into another field`).toBe(false);
  }
}

describe('real Tesseract OCR on synthetic fixtures (Node)', () => {
  let pngCands: Candidate[] = [];
  let jpgCands: Candidate[] = [];

  it('demo_contact.png: detects email, phone and date at the expected locations', async () => {
    const bytes = readFixture('demo_contact.png');
    const d = readPngDimensions(bytes)!;
    pngCands = await ocr(bytes, d.width, d.height);
    expectFixtureFields('demo_contact.png', pngCands);
  });

  it('demo_contact_alt.jpg: detects its own, different values', async () => {
    const bytes = readFixture('demo_contact_alt.jpg');
    const d = readJpegDimensions(bytes)!;
    jpgCands = await ocr(bytes, d.width, d.height);
    expectFixtureFields('demo_contact_alt.jpg', jpgCands);
  });

  it('changing the input changes the recognised values', () => {
    const png = new Set(pngCands.map((c) => c.text));
    const jpg = new Set(jpgCands.map((c) => c.text));
    expect(png.size).toBeGreaterThan(0);
    expect([...jpg].some((t) => png.has(t))).toBe(false);
  });

  it('a blank page yields no words and no candidates', async () => {
    const res = await worker.recognize(makeSolidPng(600, 400), {}, { blocks: true, text: false });
    const page = toOcrPageResult(res.data as unknown as TesseractPageLike, 0, 600, 400, 0);
    expect(detectCandidates(page)).toEqual([]);
  });
});
