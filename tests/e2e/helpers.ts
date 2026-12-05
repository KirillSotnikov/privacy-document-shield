import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { fixture, fixturePath, locationVerdict, readFixture, type Rect } from '../helpers/fixtures';

export const APP_ORIGIN = 'http://127.0.0.1:4173';

export async function openApp(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Privacy Document Shield' })).toBeVisible();
}

/** Select a synthetic fixture through the real file input (hash-verified first). */
export async function selectFixture(page: Page, name: string) {
  readFixture(name); // throws if the fixture does not match the manifest hash
  await page.getByTestId('file-input').setInputFiles(fixturePath(name));
}

export async function selectBuffer(page: Page, name: string, mimeType: string, buffer: Buffer) {
  await page.getByTestId('file-input').setInputFiles({ name, mimeType, buffer });
}

export async function expectLoaded(page: Page, dims = '1530 × 1980 px') {
  await expect(page.getByTestId('doc-dimensions')).toHaveText(dims);
  await expect(page.locator('canvas.page-canvas')).toHaveCount(1);
}

export async function runOcrAndWait(page: Page, pageNo = 1) {
  await page.getByRole('button', { name: new RegExp(`^(Re-)?[Rr]un OCR on page ${pageNo}$`) }).click();
  await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'done', { timeout: 90_000 });
}

export async function candidateTexts(page: Page, pageIndex?: number): Promise<{ category: string; text: string }[]> {
  const sel = pageIndex === undefined ? '[data-testid=candidate-item]' : `[data-testid=candidate-item][data-page="${pageIndex}"]`;
  return page.locator(sel).evaluateAll((els) =>
    els.map((el) => ({
      category: el.getAttribute('data-category') ?? '',
      text: (el.querySelector('[data-testid=candidate-text]')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    })),
  );
}

/** Highlight boxes on screen, converted to rects normalised against the displayed page wrapper. */
export async function displayedCandidateRects(page: Page): Promise<{ category: string; page: number; rect: Rect }[]> {
  const wrapper = await page.getByTestId('page-wrapper').boundingBox();
  if (!wrapper) throw new Error('page wrapper not visible');
  // The canvas must exactly cover the wrapper, otherwise highlights would be misaligned.
  const canvas = await page.locator('canvas.page-canvas').boundingBox();
  expect(canvas).not.toBeNull();
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(canvas![k] - wrapper[k])).toBeLessThan(1);
  // The whole page must be visible inside the preview stage (no clipping).
  const stage = (await page.getByTestId('preview-stage').boundingBox())!;
  expect(wrapper.x).toBeGreaterThanOrEqual(stage.x - 0.5);
  expect(wrapper.y).toBeGreaterThanOrEqual(stage.y - 0.5);
  expect(wrapper.x + wrapper.width).toBeLessThanOrEqual(stage.x + stage.width + 0.5);
  expect(wrapper.y + wrapper.height).toBeLessThanOrEqual(stage.y + stage.height + 0.5);
  const boxes = page.getByTestId('candidate-box');
  const out = [];
  for (const b of await boxes.all()) {
    const bb = (await b.boundingBox())!;
    out.push({
      category: (await b.getAttribute('data-category'))!,
      page: Number(await b.getAttribute('data-page')),
      rect: {
        x: (bb.x - wrapper.x) / wrapper.width,
        y: (bb.y - wrapper.y) / wrapper.height,
        w: bb.width / wrapper.width,
        h: bb.height / wrapper.height,
      },
    });
  }
  return out;
}

/**
 * Assert the on-screen highlights match the manifest fields of a fixture page
 * using the location criteria in tests/helpers/fixtures.ts (centre inside,
 * ≥ 50 % of the highlight inside the field, no overlap with other fields).
 */
export async function expectHighlightsMatch(page: Page, fixtureName: string, pageIndex: number) {
  const fields = fixture(fixtureName).pages.find((p) => p.index === pageIndex)!.fields;
  const shown = await displayedCandidateRects(page);
  expect(shown.every((s) => s.page === pageIndex)).toBe(true);
  for (const f of fields) {
    const box = shown.filter((s) => s.category === f.category);
    expect(box, `${fixtureName} p${pageIndex} ${f.category} highlight`).toHaveLength(1);
    const others = fields.filter((o) => o !== f).map((o) => o.expected_region_normalized);
    const v = locationVerdict(box[0]!.rect, f.expected_region_normalized, others);
    expect(v.center, `${f.category} centre`).toBe(true);
    expect(v.insideFraction, `${f.category} inside fraction`).toBeGreaterThanOrEqual(0.5);
    expect(v.spill, `${f.category} spill`).toBe(false);
  }
}

export async function expectCandidatesEqualFixture(page: Page, fixtureName: string, pageIndex: number) {
  const fields = fixture(fixtureName).pages.find((p) => p.index === pageIndex)!.fields;
  const got = await candidateTexts(page, pageIndex);
  expect(got.sort((a, b) => a.category.localeCompare(b.category))).toEqual(
    fields.map((f) => ({ category: f.category, text: f.value })).sort((a, b) => a.category.localeCompare(b.category)),
  );
}

/** Records every request/websocket seen by the context, including worker requests. */
export function recordNetwork(context: BrowserContext) {
  const requests: string[] = [];
  const websockets: string[] = [];
  context.on('request', (r) => requests.push(r.url()));
  context.on('page', (p) => p.on('websocket', (ws) => websockets.push(ws.url())));
  return {
    requests,
    websockets,
    nonLoopback: () => requests.filter((u) => !isLoopbackOrInline(u)),
  };
}

export function isLoopbackOrInline(url: string): boolean {
  if (url.startsWith('data:') || url.startsWith('blob:')) return true;
  const u = new URL(url);
  return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost') && u.port === '4173';
}

export async function storageSnapshot(page: Page) {
  return page.evaluate(async () => ({
    localStorage: localStorage.length,
    sessionStorage: sessionStorage.length,
    indexedDB: (await indexedDB.databases()).map((d) => d.name ?? ''),
    cacheStorage: await caches.keys(),
    serviceWorkers: (await navigator.serviceWorker.getRegistrations()).length,
    cookie: document.cookie,
  }));
}

export async function bodyText(locator: Locator) {
  return (await locator.innerText()).replace(/\s+/g, ' ');
}

/**
 * Affirmative safety/success claims the UI must never make (even after a
 * successful export, which only reports which checks passed). Negated phrases
 * ("no file is redacted") are excluded by the look-behind on "no"/"not".
 */
export const SUCCESS_CLAIMS: RegExp[] = [
  /safe to share/i,
  /(?<!\b(?:no|not)\b[^.]{0,20})\b(?:file|document|page|output|export)s? (?:is|are|was|were|has been|have been) (?:now )?(?:sanitized|redacted|anonymi[sz]ed|cleaned)\b/i,
  /\b(?:sanitization|redaction|anonymi[sz]ation) (?:complete|succeeded|successful|passed)\b/i,
  /\bsuccessfully (?:sanitized|redacted|anonymi[sz]ed)\b/i,
  /\bverified (?:safe|clean|sanitized)\b/i,
];

export async function expectNoSuccessClaims(page: Page) {
  const text = await bodyText(page.locator('body'));
  for (const re of SUCCESS_CLAIMS) expect(text, String(re)).not.toMatch(re);
  // The limitation disclaimer must be visible instead.
  expect(text).toContain('anything not masked stays visible; output checks do not guarantee anonymity');
}
