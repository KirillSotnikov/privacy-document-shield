/**
 * Local-only behaviour, observed in the browser on the production build:
 * every request from page AND workers (OCR worker, PDF.js worker) from a fresh
 * load through automatic scanning, review, export and reset must go to the
 * loopback app origin. Also checks storage, service workers, console output
 * and CSP violations. (OS-level egress blocking: offline.spec.ts.)
 */
import { expect, test, type ConsoleMessage } from '@playwright/test';
import { allSyntheticValues } from '../helpers/fixtures';
import { APP_ORIGIN, confirmAndExport, openApp, recordNetwork, selectFixture, storageSnapshot, waitForScan } from './helpers';

test('fresh load → PNG scan → PDF scan → export → reset uses only loopback, stores nothing, logs nothing', async ({ browser }, testInfo) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const net = recordNetwork(context);
  const consoleLines: string[] = [];
  const onConsole = (m: ConsoleMessage) => consoleLines.push(`${m.type()}: ${m.text()}`);
  context.on('console', onConsole);
  const page = await context.newPage();
  page.on('worker', (w) => w.on('console', onConsole));
  page.on('pageerror', (e) => consoleLines.push(`pageerror: ${e.message}`));

  await openApp(page);
  await selectFixture(page, 'demo_contact.png');
  await waitForScan(page);
  await expect(page.getByTestId('detected-count')).toHaveText('4');

  await selectFixture(page, 'demo_two_pages.pdf');
  await waitForScan(page);
  await page.getByTestId('page-thumb').nth(1).click();
  await expect(page.getByTestId('page-indicator')).toHaveText('Page 2 of 2');
  await confirmAndExport(page, testInfo);
  await page.getByTestId('review-done').click();

  const beforeReset = await storageSnapshot(page);
  await page.getByTestId('new-document').click(); // no confirmation needed right after a successful export
  await expect(page.getByTestId('dropzone')).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  const afterReset = await storageSnapshot(page);

  // 1. Network: loopback app origin only, no WebSockets.
  expect(net.nonLoopback(), 'non-loopback requests').toEqual([]);
  expect(net.websockets).toEqual([]);
  // Coverage: worker-initiated requests were observed, so the recorder sees them.
  const paths = net.requests.filter((u) => u.startsWith(APP_ORIGIN)).map((u) => new URL(u).pathname);
  expect(paths).toContain('/vendor/tesseract/worker.min.js');
  expect(paths.some((p) => /^\/vendor\/tesseract-core\/tesseract-core-.*lstm\.wasm\.js$/.test(p))).toBe(true);
  expect(paths).toContain('/vendor/tessdata/eng.traineddata.gz');
  expect(paths.some((p) => p.startsWith('/assets/pdf.worker'))).toBe(true);
  // The document itself is never requested from or sent to the server; no POST/PUT at all.
  expect(paths.some((p) => /demo_|fixtures|redacted/.test(p))).toBe(false);

  // 2. Storage: nothing persisted (OCR model cache disabled, no app storage).
  for (const snap of [beforeReset, afterReset]) {
    expect(snap).toEqual({ localStorage: 0, sessionStorage: 0, indexedDB: [], cacheStorage: [], serviceWorkers: 0, cookie: '' });
  }
  const state = await context.storageState();
  expect(state.cookies).toEqual([]);
  expect(state.origins).toEqual([]);

  // 3. Console: no document values, no CSP violations, no errors.
  const joined = consoleLines.join('\n');
  for (const v of allSyntheticValues()) expect(joined).not.toContain(v);
  expect(joined).not.toMatch(/Content Security Policy|Refused to/i);
  expect(consoleLines.filter((l) => l.startsWith('error') || l.startsWith('pageerror'))).toEqual([]);

  await context.close();
});

test('only GET requests are made (nothing is uploaded)', async ({ page, context }) => {
  const methods = new Set<string>();
  context.on('request', (r) => methods.add(r.method()));
  await openApp(page);
  await selectFixture(page, 'demo_two_pages.pdf');
  await waitForScan(page);
  expect([...methods]).toEqual(['GET']);
});

test('CSP is active in the production build and blocks remote connections', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (m) => violations.push(m.text()));
  await openApp(page);
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("connect-src 'self'");
  const { result, directives } = await page.evaluate(async () => {
    // The standard `securitypolicyviolation` event is the browser-neutral signal
    // that CSP (not a network error) blocked the request. Firefox does not report
    // CSP violations as page console messages, so the console text is checked
    // only in Chromium below (Week 6, PDS-N04).
    const seen: string[] = [];
    document.addEventListener('securitypolicyviolation', (e) => seen.push(e.effectiveDirective));
    let outcome = 'fetched';
    try {
      await fetch('https://example.com/');
    } catch {
      outcome = 'blocked';
    }
    await new Promise((r) => setTimeout(r, 100)); // violation events are dispatched asynchronously
    return { result: outcome, directives: seen };
  });
  expect(result).toBe('blocked');
  expect(directives).toContain('connect-src');
  if (test.info().project.name === 'chromium') expect(violations.join('\n')).toMatch(/Content Security Policy/);
});
