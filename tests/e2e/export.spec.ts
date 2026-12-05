/**
 * Masked PDF export (M6 sanitizer → M7 fresh encoder → M8 validator), end to end
 * in the browser against the production build. Every downloaded file is
 * checked again test-side (PDF.js in Node) and re-imported into the app for a
 * real OCR leakage check: masked values must not be recognisable any more.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { fixture } from '../helpers/fixtures';
import {
  candidateTexts,
  expectCandidatesEqualFixture,
  expectLoaded,
  expectNoSuccessClaims,
  openApp,
  recordNetwork,
  runOcrAndWait,
  selectBuffer,
  selectFixture,
} from './helpers';

async function approveAndExport(page: Page, testInfo: import('@playwright/test').TestInfo): Promise<Buffer> {
  await page.getByRole('button', { name: 'Approve masks' }).click();
  await page.getByRole('button', { name: 'Export masked PDF' }).click();
  await expect(page.getByTestId('export-status')).toHaveAttribute('data-status', 'passed', { timeout: 60_000 });
  const checks = page.getByTestId('export-checks').locator('li');
  await expect(checks).toHaveCount(4);
  for (const id of ['structure', 'mask-pixels', 'pdfjs-reopen', 'rendered-pixels']) {
    await expect(page.locator(`[data-check="${id}"]`)).toHaveAttribute('data-passed', 'true');
  }
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-link').click()]);
  expect(download.suggestedFilename()).toBe('masked-document.pdf');
  const path = testInfo.outputPath('masked-document.pdf');
  await download.saveAs(path);
  return readFileSync(path);
}

/** Test-side independent look at the downloaded bytes. */
async function pdfFacts(bytes: Buffer) {
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const doc = await task.promise;
  let textItems = 0;
  for (let i = 1; i <= doc.numPages; i++) textItems += (await (await doc.getPage(i)).getTextContent()).items.length;
  const facts = { pages: doc.numPages, textItems, header: bytes.subarray(0, 8).toString('latin1') };
  await task.destroy();
  return facts;
}

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test('PNG: masks are burned in; re-imported export no longer reveals the masked values', async ({ page, context }, testInfo) => {
  const net = recordNetwork(context);
  await selectFixture(page, 'demo_contact.png');
  await expectLoaded(page);
  await runOcrAndWait(page);
  await page.getByRole('button', { name: 'Mask all suggestions on this page' }).click();
  const bytes = await approveAndExport(page, testInfo);
  await expect(page.getByTestId('export-limitations')).toContainText('anything you did not mask is still visible');
  await expectNoSuccessClaims(page);

  expect(await pdfFacts(bytes)).toEqual({ pages: 1, textItems: 0, header: '%PDF-1.7' });
  for (const v of fixture('demo_contact.png').pages[0]!.fields.map((f) => f.value)) {
    expect(bytes.includes(Buffer.from(v))).toBe(false);
  }
  expect(net.nonLoopback()).toEqual([]);

  // Leakage check with the app's own real OCR on the exported file.
  await selectBuffer(page, 'masked-document.pdf', 'application/pdf', bytes);
  await expectLoaded(page);
  await expect(page.getByTestId('doc-kind')).toHaveText('PDF');
  await runOcrAndWait(page);
  expect(Number(await page.getByTestId('ocr-word-count').innerText())).toBeGreaterThan(10); // rest still readable
  await expect(page.getByTestId('candidate-count')).toHaveText('0');
});

test('two-page PDF: only the approved mask is applied, on the right page', async ({ page }, testInfo) => {
  await selectFixture(page, 'demo_two_pages.pdf');
  await expectLoaded(page);
  await runOcrAndWait(page, 1);
  await page.getByRole('button', { name: 'Add mask for Email candidate on page 1' }).click();
  const bytes = await approveAndExport(page, testInfo);
  expect((await pdfFacts(bytes)).pages).toBe(2);

  await selectBuffer(page, 'masked-document.pdf', 'application/pdf', bytes);
  await expect(page.getByTestId('page-indicator')).toHaveText('1 of 2');
  await runOcrAndWait(page, 1);
  const p1 = (await candidateTexts(page, 0)).map((c) => c.text).sort();
  expect(p1).toEqual(['(202) 555-0142', '1995-05-14']); // email gone, unmasked fields remain
  await page.getByRole('button', { name: 'Next page →' }).click();
  await expect(page.getByTestId('page-indicator')).toHaveText('2 of 2');
  await runOcrAndWait(page, 2);
  await expectCandidatesEqualFixture(page, 'demo_two_pages.pdf', 1); // page 2 untouched
});

test('editing masks or resetting after export withdraws the download', async ({ page }, testInfo) => {
  await selectFixture(page, 'demo_contact.png');
  await expectLoaded(page);
  await runOcrAndWait(page);
  await page.getByRole('button', { name: 'Mask all suggestions on this page' }).click();
  await approveAndExport(page, testInfo);
  await page.getByTestId('mask-box').first().focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('download-link')).toHaveCount(0);
  await expect(page.getByTestId('export-status')).toHaveAttribute('data-status', 'idle');
  await expect(page.getByRole('button', { name: 'Export masked PDF' })).toBeDisabled();

  await page.getByRole('button', { name: 'Approve masks' }).click();
  await page.getByRole('button', { name: 'Export masked PDF' }).click();
  await expect(page.getByTestId('download-link')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Reset session' }).click();
  await expect(page.getByTestId('download-link')).toHaveCount(0);
  await expect(page.getByTestId('export-status')).toHaveAttribute('data-status', 'idle');
});

test('unsafe overlay control: export re-rasterises it, so the hidden text is no longer extractable', async ({ page }, testInfo) => {
  await selectFixture(page, 'unsafe_overlay_control.pdf');
  await expect(page.getByTestId('page-indicator')).toHaveText('1 of 1');
  await page.getByRole('button', { name: 'Add manual mask' }).click();
  const bytes = await approveAndExport(page, testInfo);
  expect(await pdfFacts(bytes)).toEqual({ pages: 1, textItems: 0, header: '%PDF-1.7' });
  expect(bytes.includes(Buffer.from('hidden@example.net'))).toBe(false);
});
