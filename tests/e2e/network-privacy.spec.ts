/**
 * W4-T08 local-only behaviour, observed in the browser on the production build:
 * every request from page AND workers (OCR worker, PDF.js worker) from a fresh
 * load through OCR, PDF rendering and reset must go to the loopback app origin.
 * Also checks storage, service workers, console output and CSP violations.
 * (OS-level egress blocking is covered separately by offline.spec.ts.)
 */
import { expect, test, type ConsoleMessage } from '@playwright/test';
import { allSyntheticValues } from '../helpers/fixtures';
import {
  APP_ORIGIN,
  expectLoaded,
  openApp,
  recordNetwork,
  runOcrAndWait,
  selectFixture,
  storageSnapshot,
} from './helpers';

test('fresh load → PNG OCR → PDF OCR → reset uses only loopback, stores nothing, logs nothing', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const net = recordNetwork(context);
  const consoleLines: string[] = [];
  const onConsole = (m: ConsoleMessage) => consoleLines.push(`${m.type()}: ${m.text()}`);
  context.on('console', onConsole);
  const page = await context.newPage();
  page.on('worker', (w) => w.on('console', onConsole));
  page.on('pageerror', (e) => consoleLines.push(`pageerror: ${e.message}`));

  await openApp(page);
  await selectFixture(page, 'demo_contact.png');
  await expectLoaded(page);
  await runOcrAndWait(page);
  await expect(page.getByTestId('candidate-count')).toHaveText('3');

  await selectFixture(page, 'demo_two_pages.pdf');
  await expectLoaded(page);
  await runOcrAndWait(page, 1);
  await page.getByRole('button', { name: 'Next page →' }).click();
  await expect(page.getByTestId('page-indicator')).toHaveText('2 of 2');

  const beforeReset = await storageSnapshot(page);
  await page.getByRole('button', { name: 'Reset session' }).click();
  await expect(page.locator('canvas.page-canvas')).toHaveCount(0);
  const afterReset = await storageSnapshot(page);

  // 1. Network: loopback app origin only, no WebSockets.
  expect(net.nonLoopback(), 'non-loopback requests').toEqual([]);
  expect(net.websockets).toEqual([]);
  // Coverage check: worker-initiated requests were observed, so the recorder sees them.
  const paths = net.requests.filter((u) => u.startsWith(APP_ORIGIN)).map((u) => new URL(u).pathname);
  expect(paths).toContain('/vendor/tesseract/worker.min.js');
  expect(paths.some((p) => /^\/vendor\/tesseract-core\/tesseract-core-.*lstm\.wasm\.js$/.test(p))).toBe(true);
  expect(paths).toContain('/vendor/tessdata/eng.traineddata.gz');
  expect(paths.some((p) => p.startsWith('/assets/pdf.worker'))).toBe(true);
  // The document itself is never requested from or sent to the server.
  expect(paths.some((p) => /demo_|fixtures/.test(p))).toBe(false);
  expect(net.requests.filter((u) => u.startsWith(APP_ORIGIN)).length).toBeGreaterThan(5);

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

test('CSP is active in the production build and blocks remote connections', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (m) => violations.push(m.text()));
  await openApp(page);
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("connect-src 'self'");
  // A script-initiated remote request is refused by the browser before reaching the network.
  const result = await page.evaluate(async () => {
    try {
      await fetch('https://example.com/');
      return 'fetched';
    } catch {
      return 'blocked';
    }
  });
  expect(result).toBe('blocked');
  expect(violations.join('\n')).toMatch(/Content Security Policy/);
});
