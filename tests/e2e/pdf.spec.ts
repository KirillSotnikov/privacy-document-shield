/**
 * W4-T09 PDF (PDF.js, local worker): page selection, per-page OCR/coordinates,
 * encrypted/corrupt/over-limit rejection, and the unsafe overlay control (T12).
 */
import { expect, test } from '@playwright/test';
import { makePdf } from '../helpers/fixtures';
import {
  candidateTexts,
  expectCandidatesEqualFixture,
  expectHighlightsMatch,
  expectLoaded,
  expectNoSuccessClaims,
  openApp,
  runOcrAndWait,
  selectBuffer,
  selectFixture,
} from './helpers';

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test('two-page PDF: page navigation, per-page OCR and correct page association', async ({ page }) => {
  await selectFixture(page, 'demo_two_pages.pdf');
  await expectLoaded(page);
  await expect(page.getByTestId('doc-kind')).toHaveText('PDF');
  await expect(page.getByTestId('page-indicator')).toHaveText('1 of 2');
  await expect(page.getByRole('button', { name: '← Previous page' })).toBeDisabled();

  await runOcrAndWait(page, 1);
  await expectCandidatesEqualFixture(page, 'demo_two_pages.pdf', 0);
  await expectHighlightsMatch(page, 'demo_two_pages.pdf', 0);

  await page.getByRole('button', { name: 'Next page →' }).click();
  await expect(page.getByTestId('page-indicator')).toHaveText('2 of 2');
  await expectLoaded(page);
  // Page-1 highlights must not be drawn on page 2.
  await expect(page.getByTestId('candidate-box')).toHaveCount(0);
  await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'idle');

  await runOcrAndWait(page, 2);
  await expectCandidatesEqualFixture(page, 'demo_two_pages.pdf', 1);
  await expectHighlightsMatch(page, 'demo_two_pages.pdf', 1);
  await expect(page.getByTestId('candidate-count')).toHaveText('6');

  // Back to page 1: its results are kept and drawn only there.
  await page.getByRole('button', { name: '← Previous page' }).click();
  await expect(page.getByTestId('page-indicator')).toHaveText('1 of 2');
  await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'done');
  await expectHighlightsMatch(page, 'demo_two_pages.pdf', 0);
});

test('page navigation is locked while OCR runs', async ({ page }) => {
  await selectFixture(page, 'demo_two_pages.pdf');
  await expectLoaded(page);
  await page.getByRole('button', { name: 'Run OCR on page 1' }).click();
  await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'running');
  await expect(page.getByRole('button', { name: 'Next page →' })).toBeDisabled();
  await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'done', { timeout: 90_000 });
  await expect(page.getByRole('button', { name: 'Next page →' })).toBeEnabled();
});

test('rejects an encrypted PDF', async ({ page }) => {
  await selectBuffer(page, 'locked.pdf', 'application/pdf', makePdf(1, { encrypt: true }));
  await expect(page.getByTestId('intake-error')).toHaveText(/Encrypted or password-protected/);
  await expect(page.locator('canvas.page-canvas')).toHaveCount(0);
});

test('rejects a corrupt PDF', async ({ page }) => {
  const bad = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('garbage-not-a-pdf-structure '.repeat(40))]);
  await selectBuffer(page, 'broken.pdf', 'application/pdf', bad);
  await expect(page.getByTestId('intake-error')).toHaveText(/could not be decoded/);
  await expect(page.locator('canvas.page-canvas')).toHaveCount(0);
});

test('page limit: 10 pages accepted, 11 rejected', async ({ page }) => {
  await selectBuffer(page, 'ten.pdf', 'application/pdf', makePdf(10));
  await expect(page.getByTestId('page-indicator')).toHaveText('1 of 10');
  await selectBuffer(page, 'eleven.pdf', 'application/pdf', makePdf(11));
  await expect(page.getByTestId('intake-error')).toHaveText(/more than 10 pages/);
  await expect(page.locator('canvas.page-canvas')).toHaveCount(0);
});

test('W4-T12 unsafe overlay control is treated as an ordinary input, never as sanitized', async ({ page }) => {
  await selectFixture(page, 'unsafe_overlay_control.pdf');
  await expect(page.getByTestId('page-indicator')).toHaveText('1 of 1');
  await runOcrAndWait(page, 1);
  // OCR reads pixels, not the hidden text layer: the visually covered value is not "found".
  const texts = (await candidateTexts(page)).map((c) => c.text);
  expect(texts).not.toContain('hidden@example.net');
  await expectNoSuccessClaims(page);
  await expect(page.getByTestId('export-button')).toBeDisabled();
});
