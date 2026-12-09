/**
 * Unified Export & Download (sanitizer → fresh image-only PDF → 4 mandatory
 * output checks → automatic download), end to end against the production
 * build. Every downloaded file is checked again test-side: PDF.js in Node for
 * structure/text, zlib decoding of the page images for pixels, and a re-import
 * into the app (real OCR) as a leakage check.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { fixture, fixturePath, sha256 } from '../helpers/fixtures';
import {
  blackFraction,
  boxes,
  candidateTexts,
  closeDialog,
  confirmAndExport,
  decodeImagePdf,
  drawRedaction,
  expectCandidatesEqualFixture,
  expectNoSuccessClaims,
  normalizedRect,
  openApp,
  recordNetwork,
  selectBuffer,
  selectFixture,
  waitForScan,
  entitySel,
} from './helpers';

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

async function reimport(page: Page, name: string, bytes: Buffer) {
  await page.getByTestId('review-done').click();
  await selectBuffer(page, name, 'application/pdf', bytes);
  await expect(page.getByTestId('doc-kind')).toHaveText('PDF');
  await waitForScan(page);
}

const item = (page: Page, category: string, pageIndex = 0) =>
  page.locator(`[data-testid=candidate-item]${entitySel(category)}[data-page="${pageIndex}"]`);

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test('Scenario A: image → automatic suggestions → adjust → confirm → one Export & Download action', async ({ page, context }, testInfo) => {
  const net = recordNetwork(context);
  const sourceHash = sha256(readFileSync(fixturePath('demo_contact.png')));
  await selectFixture(page, 'demo_contact.png');
  await waitForScan(page);
  await expect(boxes(page)).toHaveCount(4);
  // Export is not possible before confirmation.
  await page.getByTestId('header-export').click();
  await expect(page.getByTestId('export-button')).toBeDisabled();
  await page.keyboard.press('Escape');

  const { bytes, name } = await confirmAndExport(page, testInfo);
  expect(name).toBe('demo_contact-redacted.pdf');
  // No second download button was needed; a fallback link exists.
  await expect(page.getByTestId('download-link')).toHaveAttribute('download', 'demo_contact-redacted.pdf');
  await expect(page.getByTestId('export-file-name')).toHaveText('demo_contact-redacted.pdf');
  await expect(page.getByTestId('export-limitations')).toContainText('Anything you did not redact is still visible');
  await expectNoSuccessClaims(page);

  expect(await pdfFacts(bytes)).toEqual({ pages: 1, textItems: 0, header: '%PDF-1.7' });
  for (const v of fixture('demo_contact.png').pages[0]!.fields.map((f) => f.value)) {
    expect(bytes.includes(Buffer.from(v))).toBe(false);
  }
  expect(net.nonLoopback()).toEqual([]);
  // The source file is untouched.
  expect(sha256(readFileSync(fixturePath('demo_contact.png')))).toBe(sourceHash);

  // Leakage check with the app's own real OCR on the exported file.
  await reimport(page, name, bytes);
  expect(Number(await page.getByTestId('ocr-words-0').textContent())).toBeGreaterThan(10); // rest still readable
  await expect(page.getByTestId('candidate-item')).toHaveCount(0);
  await expect(page.getByTestId('no-findings')).toBeVisible();
});

test('Scenario B: multi-page PDF — redactions on both pages land on the correct pages', async ({ page }, testInfo) => {
  await selectFixture(page, 'demo_two_pages.pdf');
  await waitForScan(page);
  // Keep page-1 phone and page-2 date visible; everything else is redacted.
  await item(page, 'phone', 0).getByTestId('candidate-toggle').uncheck();
  await item(page, 'date', 1).getByTestId('candidate-toggle').uncheck();
  await page.getByTestId('header-export').click();
  await expect(page.getByTestId('sum-pages-with')).toHaveText('1–2');
  await expect(page.getByTestId('sum-auto')).toHaveText('6 of 8');
  await page.keyboard.press('Escape');
  const { bytes, name } = await confirmAndExport(page, testInfo);
  expect(name).toBe('demo_two_pages-redacted.pdf');
  expect((await pdfFacts(bytes)).pages).toBe(2);

  await reimport(page, name, bytes);
  expect((await candidateTexts(page, 0)).map((c) => c.text)).toEqual(['(202) 555-0142']);
  expect((await candidateTexts(page, 1)).map((c) => c.text)).toEqual(['1988-11-23']);
});

test('Scenario C: a deselected false positive stays visible in the exported file', async ({ page }, testInfo) => {
  await selectFixture(page, 'demo_contact.png');
  await waitForScan(page);
  // Treat the date as a false positive: deselect it on the document.
  await boxes(page, { category: 'date' }).click();
  await page.getByTestId('menu-deselect').click();
  const dateRect = await normalizedRect(page, boxes(page, { category: 'date' }), 0);
  const emailRect = await normalizedRect(page, boxes(page, { category: 'email' }), 0);
  const { bytes, name } = await confirmAndExport(page, testInfo);
  const [img] = decodeImagePdf(bytes);
  expect(img!.width).toBe(1530);
  expect(blackFraction(img!, emailRect)).toBe(1);
  expect(blackFraction(img!, dateRect)).toBeLessThan(0.5);

  await reimport(page, name, bytes);
  expect((await candidateTexts(page)).map((c) => c.text)).toEqual(['1995-05-14']);
});

test('Scenario D: a manual redaction over undetected text overwrites those pixels', async ({ page }, testInfo) => {
  await selectFixture(page, 'demo_contact.png');
  await waitForScan(page);
  // The "Purpose: …" line is not detected automatically; cover it by hand, then zoom (must not matter).
  await drawRedaction(page, 0, [0.07, 0.622], [0.45, 0.66]);
  await page.keyboard.press('Escape');
  await page.getByTestId('zoom-in').click();
  await page.getByTestId('zoom-in').click();
  const manual = boxes(page, { source: 'manual' });
  await manual.scrollIntoViewIfNeeded();
  const r = await normalizedRect(page, manual, 0);
  // Before export, the area contains dark text on white (not already black).
  const { bytes } = await confirmAndExport(page, testInfo);
  const [img] = decodeImagePdf(bytes);
  expect(blackFraction(img!, r, 2)).toBe(1);
  // Pixels just outside the redaction are untouched (not black).
  expect(blackFraction(img!, { x: r.x, y: r.y + r.h + 0.02, w: r.w, h: 0.02 }, 0)).toBeLessThan(0.2);
});

test('Export & Download is a single guarded action: duplicates are ignored, edits withdraw the result', async ({ page }, testInfo) => {
  await selectFixture(page, 'demo_contact.png');
  await waitForScan(page);
  await page.getByTestId('header-export').click();
  await page.getByTestId('approve-checkbox').check();
  let downloads = 0;
  page.on('download', () => downloads++);
  // Two clicks in the same tick (before React can disable the button).
  await page.getByTestId('export-button').evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
  });
  await expect(page.getByTestId('export-status')).toHaveAttribute('data-status', 'passed', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  expect(downloads).toBe(1);
  await page.getByTestId('review-done').click();

  // Already confirmed and unchanged: the header action exports directly.
  const [again] = await Promise.all([page.waitForEvent('download'), page.getByTestId('header-export').click()]);
  expect(again.suggestedFilename()).toBe('demo_contact-redacted.pdf');
  await expect(page.getByTestId('export-status')).toHaveAttribute('data-status', 'passed');
  await page.getByTestId('review-done').click();

  // Editing after export withdraws the download and the approval.
  await boxes(page, { category: 'email' }).focus();
  await page.keyboard.press('ArrowLeft');
  await page.getByTestId('header-export').click();
  await expect(page.getByTestId('download-link')).toHaveCount(0);
  await expect(page.getByTestId('export-status')).toHaveAttribute('data-status', 'idle');
  await expect(page.getByTestId('export-button')).toBeDisabled();
  void testInfo;
});

test('unsafe overlay control: export re-rasterises it, so the hidden text is no longer extractable', async ({ page }, testInfo) => {
  await selectFixture(page, 'unsafe_overlay_control.pdf');
  await waitForScan(page);
  await drawRedaction(page, 0, [0.1, 0.1], [0.5, 0.2]);
  await page.keyboard.press('Escape');
  const { bytes } = await confirmAndExport(page, testInfo);
  expect(await pdfFacts(bytes)).toEqual({ pages: 1, textItems: 0, header: '%PDF-1.7' });
  expect(bytes.includes(Buffer.from('hidden@example.net'))).toBe(false);
});

test('pages that were not scanned block confirmation until retried or marked for manual review', async ({ page }, testInfo) => {
  await selectFixture(page, 'demo_two_pages.pdf');
  // Stop right away (the OCR engine is still starting), then rescan only page 1.
  await expect(page.getByTestId('scan-status')).toHaveAttribute('data-in-progress', 'true');
  await page.getByTestId('cancel-scan').click();
  await expect(page.getByTestId('scan-status')).toHaveAttribute('data-in-progress', 'false');
  await expect(page.getByTestId('page-attention')).toHaveCount(2);
  await page.locator('[data-testid=page-attention][data-page="0"]').getByTestId('retry-page').click();
  await waitForScan(page, { complete: false });
  await expect(page.locator('[data-testid=candidate-item][data-page="0"]')).toHaveCount(4);
  await expect(page.locator('[data-testid=page-thumb][data-page="1"]')).toHaveAttribute('data-status', 'cancelled');
  await expect(page.locator('[data-testid=page-attention][data-page="1"]')).toBeVisible();
  await page.getByTestId('header-export').click();
  await expect(page.getByTestId('sum-unscanned')).toHaveText('1');
  await expect(page.getByTestId('approve-checkbox')).toBeDisabled();
  await page.keyboard.press('Escape');

  await page.getByTestId('manual-review-page').click();
  await expect(page.locator('[data-testid=page-manual-note][data-page="1"]')).toContainText('draw redactions over anything sensitive');
  await drawRedaction(page, 1, [0.3, 0.42], [0.6, 0.47]); // cover page 2's phone line by hand
  await page.keyboard.press('Escape');
  const { bytes, name } = await confirmAndExport(page, testInfo);
  await reimport(page, name, bytes);
  expect((await candidateTexts(page, 0)).length).toBe(0);
  expect((await candidateTexts(page, 1)).map((c) => c.category).sort()).toEqual(['PERSON_NAME', 'date', 'email']);
});

test('closing the export dialog after success keeps the review state', async ({ page }, testInfo) => {
  await selectFixture(page, 'demo_contact.png');
  await waitForScan(page);
  await confirmAndExport(page, testInfo);
  await closeDialog(page);
  await expect(page.getByTestId('approval-status')).toHaveAttribute('data-approval', 'approved');
  await expectCandidatesEqualFixture(page, 'demo_contact.png', 0);
});
