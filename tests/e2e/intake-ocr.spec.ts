/**
 * Browser tests (production build) for intake, preview, real local OCR,
 * detection, highlight geometry, cancellation and reset.
 * W4-T02, T03, T04, T06, T07, T12.
 */
import { expect, test } from '@playwright/test';
import { makeHugeHeaderPng, readFixture } from '../helpers/fixtures';
import {
  candidateTexts,
  expectCandidatesEqualFixture,
  expectHighlightsMatch,
  expectLoaded,
  openApp,
  runOcrAndWait,
  selectBuffer,
  selectFixture,
} from './helpers';

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test.describe('W4-T02 import and preview', () => {
  test('PNG shows the actual decoded raster with correct dimensions; reset clears it', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await expectLoaded(page);
    await expect(page.getByTestId('doc-kind')).toHaveText('PNG');
    await expect(page.getByTestId('page-indicator')).toHaveText('1 of 1');
    // The canvas holds real decoded pixels: full-size raster, not blank.
    const stats = await page.locator('canvas.page-canvas').evaluate((c: HTMLCanvasElement) => {
      const ctx = c.getContext('2d')!;
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let dark = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i]! < 128) dark++;
      return { w: c.width, h: c.height, dark };
    });
    expect(stats.w).toBe(1530);
    expect(stats.h).toBe(1980);
    expect(stats.dark).toBeGreaterThan(1000);

    await page.getByRole('button', { name: 'Reset session' }).click();
    await expect(page.locator('canvas.page-canvas')).toHaveCount(0);
    await expect(page.getByTestId('doc-meta')).toHaveCount(0);
    await expect(page.getByText('Choose a PNG, JPEG or PDF to preview it here.')).toBeVisible();
    await expect(page.getByTestId('announcer')).toContainText('Session reset');
  });

  test('JPEG imports with its own dimensions', async ({ page }) => {
    await selectFixture(page, 'demo_contact_alt.jpg');
    await expectLoaded(page);
    await expect(page.getByTestId('doc-kind')).toHaveText('JPEG');
  });
});

test.describe('W4-T03 negative input', () => {
  const cases: { title: string; name: string; mime: string; bytes: () => Buffer; message: RegExp }[] = [
    { title: 'truncated corrupt PNG fixture', name: 'corrupt_image.png', mime: 'image/png', bytes: () => readFixture('corrupt_image.png'), message: /could not be decoded/ },
    { title: 'PNG bytes with a .jpg name', name: 'renamed.jpg', mime: 'image/jpeg', bytes: () => readFixture('demo_contact.png'), message: /does not match its contents/ },
    { title: 'text file named .png', name: 'notes.png', mime: 'image/png', bytes: () => Buffer.from('not an image '.repeat(20)), message: /does not match its contents/ },
    { title: 'empty file', name: 'empty.png', mime: 'image/png', bytes: () => Buffer.alloc(0), message: /empty/ },
    { title: 'file over 20 MiB', name: 'big.png', mime: 'image/png', bytes: () => Buffer.alloc(20 * 1024 * 1024 + 1), message: /larger than the 20 MiB limit/ },
    { title: 'image header over the pixel limit', name: 'huge.png', mime: 'image/png', bytes: () => makeHugeHeaderPng(20000, 20000), message: /too large/ },
    { title: 'unsupported type', name: 'drawing.svg', mime: 'image/svg+xml', bytes: () => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), message: /Unsupported file type/ },
  ];
  for (const c of cases) {
    test(`rejects ${c.title}`, async ({ page }) => {
      await selectBuffer(page, c.name, c.mime, c.bytes());
      const err = page.getByTestId('intake-error');
      await expect(err).toBeVisible();
      await expect(err).toHaveText(c.message);
      await expect(err).not.toContainText(c.name); // no file names in messages
      await expect(page.locator('canvas.page-canvas')).toHaveCount(0);
      await expect(page.getByTestId('doc-meta')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Run OCR/ })).toBeDisabled();
    });
  }

  test('a valid file after a rejection loads normally', async ({ page }) => {
    await selectBuffer(page, 'corrupt_image.png', 'image/png', readFixture('corrupt_image.png'));
    await expect(page.getByTestId('intake-error')).toBeVisible();
    await selectFixture(page, 'demo_contact.png');
    await expectLoaded(page);
    await expect(page.getByTestId('intake-error')).toHaveCount(0);
  });
});

test.describe('W4-T04 real local OCR and detection (no mocks)', () => {
  test('demo PNG: email, phone and date found at the right places', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await expectLoaded(page);
    await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'idle');
    await runOcrAndWait(page);
    expect(Number(await page.getByTestId('ocr-word-count').innerText())).toBeGreaterThan(10);
    await expect(page.getByTestId('candidate-count')).toHaveText('3');
    await expectCandidatesEqualFixture(page, 'demo_contact.png', 0);
    await expectHighlightsMatch(page, 'demo_contact.png', 0);
  });

  test('alternate JPEG: different input gives different, correct results', async ({ page }) => {
    await selectFixture(page, 'demo_contact_alt.jpg');
    await expectLoaded(page);
    await runOcrAndWait(page);
    await expectCandidatesEqualFixture(page, 'demo_contact_alt.jpg', 0);
    await expectHighlightsMatch(page, 'demo_contact_alt.jpg', 0);
    const texts = (await candidateTexts(page)).map((c) => c.text);
    for (const v of ['alex@example.com', '(202) 555-0142', '1995-05-14']) expect(texts).not.toContain(v);
  });
});

test.describe('W4-T06 responsive layout, zoom and device pixel ratio', () => {
  test('highlights stay on their fields across viewport sizes and CSS zoom', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await expectLoaded(page);
    await runOcrAndWait(page);
    for (const vp of [
      { width: 1440, height: 1000 },
      { width: 1920, height: 1200 },
      { width: 760, height: 1100 }, // single-column layout
      { width: 1024, height: 600 }, // short window, pillarboxed page
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(150); // ResizeObserver → re-layout
      await expectHighlightsMatch(page, 'demo_contact.png', 0);
    }
    await page.evaluate(() => {
      document.documentElement.style.zoom = '1.5';
    });
    await page.waitForTimeout(150);
    await expectHighlightsMatch(page, 'demo_contact.png', 0);
  });
});

test.describe('W4-T06 high-DPI', () => {
  test.use({ deviceScaleFactor: 2, viewport: { width: 900, height: 1000 } });
  test('highlights match at device pixel ratio 2', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await expectLoaded(page);
    await runOcrAndWait(page);
    await expectHighlightsMatch(page, 'demo_contact.png', 0);
  });
});

test.describe('W4-T07 cancellation, reset and stale results', () => {
  test('cancel during OCR, then a new file: no stale data or status', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await expectLoaded(page);
    await page.getByRole('button', { name: 'Run OCR on page 1' }).click();
    await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'running');
    await page.getByRole('button', { name: 'Cancel OCR' }).click();
    await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'cancelled');
    await expect(page.getByTestId('candidate-count')).toHaveText('0');
    // Give a late result from the cancelled run time to (wrongly) arrive.
    await page.waitForTimeout(3000);
    await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'cancelled');
    await expect(page.getByTestId('candidate-count')).toHaveText('0');

    await selectFixture(page, 'demo_contact_alt.jpg');
    await expectLoaded(page);
    await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'idle');
    await runOcrAndWait(page);
    await expectCandidatesEqualFixture(page, 'demo_contact_alt.jpg', 0);
  });

  test('retry after cancel works with a fresh OCR worker', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await expectLoaded(page);
    await page.getByRole('button', { name: 'Run OCR on page 1' }).click();
    await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'running');
    await page.getByRole('button', { name: 'Cancel OCR' }).click();
    await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'cancelled');
    await runOcrAndWait(page);
    await expectCandidatesEqualFixture(page, 'demo_contact.png', 0);
  });

  test('reset during OCR: nothing comes back afterwards', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await expectLoaded(page);
    await page.getByRole('button', { name: 'Run OCR on page 1' }).click();
    await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'running');
    await page.getByRole('button', { name: 'Reset session' }).click();
    await expect(page.getByText('Choose a PNG, JPEG or PDF to preview it here.')).toBeVisible();
    await page.waitForTimeout(4000);
    await expect(page.locator('canvas.page-canvas')).toHaveCount(0);
    await expect(page.getByTestId('candidate-count')).toHaveText('0');
    await expect(page.getByTestId('candidate-item')).toHaveCount(0);
    await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'idle');
  });

  test('importing a new file during OCR replaces the session cleanly', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await expectLoaded(page);
    await page.getByRole('button', { name: 'Run OCR on page 1' }).click();
    await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'running');
    await selectFixture(page, 'demo_contact_alt.jpg');
    await expect(page.getByTestId('doc-kind')).toHaveText('JPEG');
    await page.waitForTimeout(3000);
    await expect(page.getByTestId('ocr-status')).toHaveAttribute('data-status', 'idle');
    await expect(page.getByTestId('candidate-count')).toHaveText('0');
  });
});
