/**
 * W4-T08 cold OCR run with external network blocked at the OS level.
 * Run ONLY through `npm run test:offline` (scripts/run-offline-e2e.sh), which
 * starts the preview server and browser inside a network namespace that has
 * nothing but loopback. The test fails (never skips) if run without it.
 */
import { expect, test } from '@playwright/test';
import { fixture } from '../helpers/fixtures';
import { candidateTexts, confirmAndExport, expectHighlightsMatch, openApp, recordNetwork, selectFixture, waitForScan } from './helpers';

test('egress is blocked, loopback works, and a cold scan + export succeeds', async ({ browser }, testInfo) => {
  expect(process.env.PDS_EGRESS_BLOCKED, 'run via `npm run test:offline`').toBe('1');

  // External network is really unreachable from this environment…
  await expect(fetch('https://registry.npmjs.org/', { signal: AbortSignal.timeout(5000) })).rejects.toThrow();
  await expect(fetch('http://1.1.1.1/', { signal: AbortSignal.timeout(5000) })).rejects.toThrow();

  // …including for the browser, independent of the app's CSP (navigation is not subject to it).
  const probe = await browser.newContext();
  const probePage = await probe.newPage();
  await expect(probePage.goto('http://example.com/', { timeout: 10_000 })).rejects.toThrow();
  await probe.close();

  // Cold run: fresh context, no HTTP cache, OCR assets fetched from loopback only.
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const net = recordNetwork(context);
  const page = await context.newPage();
  await openApp(page);
  await selectFixture(page, 'demo_contact.png');
  await waitForScan(page);
  const got = (await candidateTexts(page)).map((c) => c.text).sort();
  expect(got).toEqual(fixture('demo_contact.png').pages[0]!.fields.map((f) => f.value).sort());
  await expectHighlightsMatch(page, 'demo_contact.png', 0);
  const { name } = await confirmAndExport(page, testInfo);
  expect(name).toBe('demo_contact-redacted.pdf');
  expect(net.nonLoopback()).toEqual([]);
  expect(net.requests.some((u) => u.endsWith('/vendor/tessdata/eng.traineddata.gz'))).toBe(true);
  await context.close();
});
