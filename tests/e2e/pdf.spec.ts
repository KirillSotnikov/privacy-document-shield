/**
 * Multi-page PDF workflow (PDF.js, local worker): automatic document-wide
 * scanning, page association, thumbnails and counts, continuous scrolling and
 * thumbnail navigation without repeated OCR; encrypted/corrupt/over-limit
 * rejection; the unsafe overlay control.
 */
import { expect, test } from '@playwright/test';
import { makePdf } from '../helpers/fixtures';
import {
  boxes,
  candidateTexts,
  expectCandidatesEqualFixture,
  expectHighlightsMatch,
  expectNoSuccessClaims,
  expectOpened,
  openApp,
  selectBuffer,
  selectFixture,
  waitForScan,
} from './helpers';

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test('two-page PDF: every page is scanned automatically with correct page association', async ({ page }) => {
  await selectFixture(page, 'demo_two_pages.pdf');
  await expectOpened(page, { kind: 'PDF', pages: 2 });
  const thumbs = page.getByTestId('page-thumb');
  await expect(thumbs).toHaveCount(2);

  // Progressive results: page 1 finishes while page 2 is still waiting or scanning.
  await expect(page.getByTestId('scan-status-text')).toHaveText(/Scanning page [12] of 2…/);
  await expect(page.locator('[data-testid=candidate-item][data-page="0"]')).toHaveCount(4, { timeout: 60_000 });
  await waitForScan(page);
  await expect(page.getByTestId('scan-status-text')).toHaveText('2 of 2 pages scanned');
  await expect(page.getByTestId('toast')).toContainText('2 of 2 pages scanned · 8 potentially sensitive fields found.');

  await expectCandidatesEqualFixture(page, 'demo_two_pages.pdf', 0);
  await expectCandidatesEqualFixture(page, 'demo_two_pages.pdf', 1);
  await expect(page.getByTestId('detected-count')).toHaveText('8');
  // Boxes are drawn on the page they belong to.
  await expect(boxes(page, { page: 0 })).toHaveCount(4);
  await expect(boxes(page, { page: 1 })).toHaveCount(4);
  await page.locator('[data-testid=page-surface][data-page="1"]').scrollIntoViewIfNeeded();
  await expectHighlightsMatch(page, 'demo_two_pages.pdf', 1);
  await page.locator('[data-testid=page-surface][data-page="0"]').scrollIntoViewIfNeeded();
  await expectHighlightsMatch(page, 'demo_two_pages.pdf', 0);

  // Thumbnails show status and counts.
  for (const i of [0, 1]) {
    await expect(thumbs.nth(i)).toHaveAttribute('data-status', 'done');
    await expect(thumbs.nth(i).getByTestId('thumb-counts')).toHaveText('4 found · 4 selected');
  }
});

test('continuous scrolling and thumbnail navigation never repeat OCR', async ({ page }) => {
  await selectFixture(page, 'demo_two_pages.pdf');
  await waitForScan(page);
  const words = [await page.getByTestId('ocr-words-0').textContent(), await page.getByTestId('ocr-words-1').textContent()];

  await page.getByTestId('page-thumb').nth(1).click();
  await expect(page.getByTestId('page-indicator')).toHaveText('Page 2 of 2');
  await expect(page.getByTestId('page-thumb').nth(1)).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-testid=page-view][data-page="1"]')).toHaveAttribute('data-rendered', 'true');

  // Natural scrolling back to the top of the document.
  await page.getByTestId('viewer-scroll').evaluate((el) => (el.scrollTop = 0));
  await expect(page.getByTestId('page-indicator')).toHaveText('Page 1 of 2');
  await page.getByTestId('viewer-scroll').hover();
  await page.mouse.wheel(0, 4000);
  await expect(page.getByTestId('page-indicator')).toHaveText('Page 2 of 2');

  // Navigation did not trigger any scan: status, counts and OCR summaries are unchanged.
  await expect(page.getByTestId('scan-status')).toHaveAttribute('data-in-progress', 'false');
  expect([await page.getByTestId('ocr-words-0').textContent(), await page.getByTestId('ocr-words-1').textContent()]).toEqual(words);
  await expect(page.getByTestId('page-status-badge')).toHaveCount(0);
});

test('clicking a finding scrolls to its page and highlights its box', async ({ page }) => {
  await selectFixture(page, 'demo_two_pages.pdf');
  await waitForScan(page);
  const item = page.locator('[data-testid=candidate-item][data-page="1"][data-entity="PHONE_NUMBER"]');
  await item.locator('.finding-main').click();
  await expect(page.getByTestId('page-indicator')).toHaveText('Page 2 of 2');
  const box = boxes(page, { page: 1, category: 'phone' });
  await expect(box).toHaveAttribute('aria-pressed', 'true');
  await expect(box).toBeInViewport();
  await expect(page.getByTestId('redaction-menu')).toContainText('Phone');
  await expect(item).toHaveClass(/is-active/);
});

test('rejects an encrypted PDF', async ({ page }) => {
  await selectBuffer(page, 'locked.pdf', 'application/pdf', makePdf(1, { encrypt: true }));
  await expect(page.getByTestId('intake-error')).toHaveText(/Encrypted or password-protected/);
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('rejects a corrupt PDF', async ({ page }) => {
  const bad = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('garbage-not-a-pdf-structure '.repeat(40))]);
  await selectBuffer(page, 'broken.pdf', 'application/pdf', bad);
  await expect(page.getByTestId('intake-error')).toHaveText(/could not be decoded/);
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('page limit: 10 pages accepted and all scanned, 11 rejected', async ({ page }) => {
  await selectBuffer(page, 'ten.pdf', 'application/pdf', makePdf(10));
  await expectOpened(page, { pages: 10 });
  await expect(page.getByTestId('page-thumb')).toHaveCount(10);
  await waitForScan(page, { timeout: 180_000 });
  await expect(page.getByTestId('scan-status-text')).toHaveText('10 of 10 pages scanned');
  // Lazy rendering: far-away pages hold no raster.
  await expect(page.locator('[data-testid=page-view][data-page="9"]')).toHaveAttribute('data-rendered', 'false');
  await page.getByTestId('page-thumb').nth(9).click();
  await expect(page.locator('[data-testid=page-view][data-page="9"]')).toHaveAttribute('data-rendered', 'true');
  await expect(page.locator('[data-testid=page-view][data-page="0"]')).toHaveAttribute('data-rendered', 'false');

  await selectBuffer(page, 'eleven.pdf', 'application/pdf', makePdf(11));
  await expect(page.getByTestId('intake-error')).toHaveText(/more than 10 pages/);
  await expect(page.locator('canvas')).toHaveCount(0);
});

test('unsafe overlay control is an ordinary input, never treated as already redacted', async ({ page }) => {
  await selectFixture(page, 'unsafe_overlay_control.pdf');
  await expectOpened(page, { pages: 1 });
  await waitForScan(page);
  // OCR reads pixels, not the hidden text layer: the visually covered value is not "found".
  const texts = (await candidateTexts(page)).map((c) => c.text);
  expect(texts).not.toContain('hidden@example.net');
  await expectNoSuccessClaims(page);
});
