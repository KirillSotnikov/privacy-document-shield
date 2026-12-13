import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { inflateSync } from 'node:zlib';
import { fixture, fixturePath, locationVerdict, readFixture, type Rect } from '../helpers/fixtures';

export const APP_ORIGIN = 'http://127.0.0.1:4173';

export async function openApp(page: Page, path = '/') {
  await page.goto(path);
  await expect(page.getByText('Privacy Document Shield').first()).toBeVisible();
  await expect(page.getByTestId('dropzone')).toBeVisible();
}

/** Select a synthetic fixture through the real file input (hash-verified first). */
export async function selectFixture(page: Page, name: string) {
  readFixture(name); // throws if the fixture does not match the manifest hash
  await page.getByTestId('file-input').setInputFiles(fixturePath(name));
}

export async function selectBuffer(page: Page, name: string, mimeType: string, buffer: Buffer) {
  await page.getByTestId('file-input').setInputFiles({ name, mimeType, buffer });
}

/** Document is open: info bar shown, page 1 raster rendered in the viewer. */
export async function expectOpened(page: Page, opts: { kind?: string; pages?: number; raster?: string } = {}) {
  await expect(page.getByTestId('doc-meta')).toBeVisible();
  if (opts.kind) await expect(page.getByTestId('doc-kind')).toHaveText(opts.kind);
  if (opts.pages !== undefined) await expect(page.getByTestId('doc-pages')).toHaveText(String(opts.pages));
  if (opts.raster) await expect(page.getByTestId('raster-0')).toHaveText(opts.raster);
  await expect(page.locator('[data-testid=page-view][data-page="0"]')).toHaveAttribute('data-rendered', 'true');
}

/** Wait until automatic scanning of the whole document has finished. */
export async function waitForScan(page: Page, opts: { complete?: boolean; timeout?: number } = {}) {
  const status = page.getByTestId('scan-status');
  await expect(status).toHaveAttribute('data-in-progress', 'false', { timeout: opts.timeout ?? 120_000 });
  if (opts.complete ?? true) await expect(status).toHaveAttribute('data-complete', 'true');
}

/**
 * The Week 4 fixture manifest (hash-verified, not edited) labels fields with the
 * legacy baseline categories. The detection engine reports entity types; this
 * maps the legacy names so specs can keep using them.
 */
export const LEGACY_ENTITY: Record<string, string> = { email: 'EMAIL_ADDRESS', phone: 'PHONE_NUMBER', date: 'DATE_OF_BIRTH' };
const LEGACY_OF: Record<string, string> = Object.fromEntries(Object.entries(LEGACY_ENTITY).map(([k, v]) => [v, k]));
/** Attribute selector for a legacy category or an entity type. */
export const entitySel = (category: string) => `[data-entity="${LEGACY_ENTITY[category] ?? category}"]`;
const legacyOf = (entity: string) => LEGACY_OF[entity] ?? entity;

/**
 * Fields the engine detects beyond the fixture's three intended demo fields:
 * the labelled name ("Name: …"), which the legacy baseline could not detect.
 * Listed explicitly so any other extra candidate still fails the comparison.
 */
export const ENGINE_EXTRAS: Record<string, Record<number, { category: string; text: string }[]>> = {
  'demo_contact.png': { 0: [{ category: 'PERSON_NAME', text: 'Alex Example' }] },
  'demo_contact_alt.jpg': { 0: [{ category: 'PERSON_NAME', text: 'Jordan Sample' }] },
  'demo_two_pages.pdf': { 0: [{ category: 'PERSON_NAME', text: 'Alex Example' }], 1: [{ category: 'PERSON_NAME', text: 'Jordan Sample' }] },
};
export const expectedCount = (fixtureName: string, pageIndex: number) =>
  fixture(fixtureName).pages.find((p) => p.index === pageIndex)!.fields.length + (ENGINE_EXTRAS[fixtureName]?.[pageIndex]?.length ?? 0);

export async function candidateTexts(page: Page, pageIndex?: number): Promise<{ category: string; text: string }[]> {
  const sel = pageIndex === undefined ? '[data-testid=candidate-item]' : `[data-testid=candidate-item][data-page="${pageIndex}"]`;
  const raw = await page.locator(sel).evaluateAll((els) =>
    els.map((el) => ({
      entity: el.getAttribute('data-entity') ?? '',
      text: (el.querySelector('[data-testid=candidate-text]')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    })),
  );
  return raw.map((r) => ({ category: legacyOf(r.entity), text: r.text }));
}

export const surface = (page: Page, pageIndex: number) =>
  page.locator(`[data-testid=page-surface][data-page="${pageIndex}"]`);

export const boxes = (page: Page, filter: { page?: number; source?: 'candidate' | 'manual'; category?: string } = {}) => {
  let sel = '[data-testid=redaction-box]';
  if (filter.page !== undefined) sel += `[data-page="${filter.page}"]`;
  if (filter.source) sel += `[data-source="${filter.source}"]`;
  if (filter.category) sel += entitySel(filter.category);
  return page.locator(sel);
};

/** On-screen rect of an element, normalised against its page surface. */
export async function normalizedRect(page: Page, el: Locator, pageIndex: number): Promise<Rect> {
  const s = await surface(page, pageIndex).boundingBox();
  const b = await el.boundingBox();
  if (!s || !b) throw new Error('element not laid out');
  return { x: (b.x - s.x) / s.width, y: (b.y - s.y) / s.height, w: b.width / s.width, h: b.height / s.height };
}

/** Suggestion boxes of one page as rects normalised against that page's displayed surface. */
export async function displayedCandidateRects(page: Page, pageIndex: number) {
  const s = (await surface(page, pageIndex).boundingBox())!;
  // The rendered raster must exactly cover the page surface, otherwise boxes would be misaligned.
  const canvas = await surface(page, pageIndex).locator('canvas').boundingBox();
  expect(canvas).not.toBeNull();
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(canvas![k] - s[k])).toBeLessThan(1);
  const out = [];
  for (const b of await boxes(page, { page: pageIndex, source: 'candidate' }).all()) {
    out.push({ category: legacyOf((await b.getAttribute('data-entity'))!), rect: await normalizedRect(page, b, pageIndex) });
  }
  return out;
}

/**
 * Assert the on-screen suggestion boxes match the manifest fields of a fixture
 * page (centre inside, ≥ 50 % of the box inside the field, no overlap with
 * other fields).
 */
export async function expectHighlightsMatch(page: Page, fixtureName: string, pageIndex: number) {
  const fields = fixture(fixtureName).pages.find((p) => p.index === pageIndex)!.fields;
  const shown = await displayedCandidateRects(page, pageIndex);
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
  const want = [...fields.map((f) => ({ category: f.category, text: f.value })), ...(ENGINE_EXTRAS[fixtureName]?.[pageIndex] ?? [])];
  const order = (a: { category: string }, b: { category: string }) => a.category.localeCompare(b.category);
  expect(got.sort(order)).toEqual(want.sort(order));
}

/** Draw a manual redaction with the Add redaction tool between two page-fraction points. */
export async function drawRedaction(page: Page, pageIndex: number, from: [number, number], to: [number, number]) {
  if ((await page.getByTestId('tool-redact').getAttribute('aria-pressed')) !== 'true') {
    await page.getByTestId('tool-redact').click();
  }
  const s = surface(page, pageIndex);
  // Scroll the viewer so the target area is in the middle of the viewport.
  const midY = (from[1] + to[1]) / 2;
  await s.evaluate((el: HTMLElement, y) => {
    const scroller = el.closest('[data-testid=viewer-scroll]') as HTMLElement;
    scroller.scrollTop = el.offsetTop + y * el.offsetHeight - scroller.clientHeight / 2;
  }, midY);
  await page.waitForTimeout(100);
  const b = (await s.boundingBox())!;
  await page.mouse.move(b.x + from[0] * b.width, b.y + from[1] * b.height);
  await page.mouse.down();
  await page.mouse.move(b.x + to[0] * b.width, b.y + to[1] * b.height, { steps: 6 });
  await page.mouse.up();
}

/** Confirm the review in the dialog and run Export & Download; returns the downloaded bytes. */
export async function confirmAndExport(page: Page, testInfo: import('@playwright/test').TestInfo): Promise<{ bytes: Buffer; name: string }> {
  await page.getByTestId('header-export').click();
  const dialog = page.getByTestId('review-dialog');
  await expect(dialog).toBeVisible();
  const box = page.getByTestId('approve-checkbox');
  if (!(await box.isChecked())) await box.check();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-button').click()]);
  await expect(page.getByTestId('export-status')).toHaveAttribute('data-status', 'passed', { timeout: 60_000 });
  const checks = page.getByTestId('export-checks').locator('li');
  await expect(checks).toHaveCount(4);
  for (const id of ['structure', 'mask-pixels', 'pdfjs-reopen', 'rendered-pixels']) {
    await expect(page.locator(`[data-check="${id}"]`)).toHaveAttribute('data-passed', 'true');
  }
  const name = download.suggestedFilename();
  const path = testInfo.outputPath(name);
  await download.saveAs(path);
  const { readFileSync } = await import('node:fs');
  return { bytes: readFileSync(path), name };
}

export async function closeDialog(page: Page) {
  await page.getByTestId('review-dialog').getByRole('button', { name: 'Close' }).first().click();
  await expect(page.getByTestId('review-dialog')).toBeHidden();
}

/**
 * Test-side, independent decoding of our image-only PDF: returns each page's
 * RGB pixels (Flate-decoded with Node's zlib, not the app's codec).
 */
export function decodeImagePdf(bytes: Buffer): { width: number; height: number; rgb: Uint8Array }[] {
  const s = bytes.toString('latin1');
  const re = /\/Subtype \/Image \/Width (\d+) \/Height (\d+) \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/g;
  const pages = [];
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const start = m.index + m[0].length;
    const data = bytes.subarray(start, start + Number(m[3]));
    pages.push({ width: Number(m[1]), height: Number(m[2]), rgb: new Uint8Array(inflateSync(data)) });
  }
  return pages;
}

/** Fraction of pixels inside a page-fraction rect (inset by `insetPx`) that are pure black. */
export function blackFraction(img: { width: number; height: number; rgb: Uint8Array }, r: Rect, insetPx = 3): number {
  const x0 = Math.ceil(r.x * img.width) + insetPx;
  const y0 = Math.ceil(r.y * img.height) + insetPx;
  const x1 = Math.floor((r.x + r.w) * img.width) - insetPx;
  const y1 = Math.floor((r.y + r.h) * img.height) - insetPx;
  let black = 0;
  let total = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.width + x) * 3;
      total++;
      if (img.rgb[i] === 0 && img.rgb[i + 1] === 0 && img.rgb[i + 2] === 0) black++;
    }
  }
  return total === 0 ? 0 : black / total;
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
  return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost') && (u.port === '4173' || u.port === '4174');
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
 * are excluded by the look-behind on "no"/"not".
 */
export const SUCCESS_CLAIMS: RegExp[] = [
  /safe to share/i,
  /(?<!\b(?:no|not)\b[^.]{0,20})\b(?:file|document|page|output|export)s? (?:is|are|was|were|has been|have been) (?:now )?(?:sanitized|redacted|anonymi[sz]ed|cleaned)\b/i,
  /\b(?:sanitization|redaction|anonymi[sz]ation) (?:complete|succeeded|successful|passed)\b/i,
  /\bsuccessfully (?:sanitized|redacted|anonymi[sz]ed)\b/i,
  /\bverified (?:safe|clean|sanitized)\b/i,
  /\bguarantee[sd]? (?:that )?(?:the )?(?:file|document)/i,
  /\bfully anonymi[sz]ed\b/i,
];

export async function expectNoSuccessClaims(page: Page) {
  const text = await bodyText(page.locator('body'));
  for (const re of SUCCESS_CLAIMS) expect(text, String(re)).not.toMatch(re);
}

/** The limitation disclaimer must be visible in the review panel. */
export async function expectDisclaimer(page: Page) {
  await expect(page.locator('.disclaimer')).toContainText('stays visible; output checks do not guarantee anonymity');
}
