/**
 * PNG output (PDS-F12, SPEC §5.1 P0-9) end to end against the production build:
 * single-page document → confirm → choose PNG → fresh PNG + 3 mandatory checks
 * → automatic download. The downloaded bytes are inspected again test-side with
 * an independent chunk walk and Node zlib, and re-imported into the app (real
 * OCR) as a leakage check. Multi-page documents are not offered PNG output.
 */
import { expect, test } from '@playwright/test';
import { inflateSync } from 'node:zlib';
import { fixture } from '../helpers/fixtures';
import { boxes, expectNoSuccessClaims, normalizedRect, openApp, recordNetwork, selectBuffer, selectFixture, waitForScan } from './helpers';

/** Independent PNG reader (test side): chunk types and raw RGB pixels. */
function readPng(bytes: Buffer) {
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const types: string[] = [];
  const idat: Buffer[] = [];
  let width = 0;
  let height = 0;
  for (let o = 8; o < bytes.length; ) {
    const len = bytes.readUInt32BE(o);
    const type = bytes.subarray(o + 4, o + 8).toString('latin1');
    const data = bytes.subarray(o + 8, o + 8 + len);
    types.push(type);
    if (type === 'IHDR') [width, height] = [data.readUInt32BE(0), data.readUInt32BE(4)];
    if (type === 'IDAT') idat.push(data);
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) rgb.set(raw.subarray(y * (width * 3 + 1) + 1, (y + 1) * (width * 3 + 1)), y * width * 3);
  return { types, width, height, rgb };
}

function blackShare(img: { width: number; height: number; rgb: Uint8Array }, r: { x: number; y: number; w: number; h: number }) {
  let black = 0;
  let total = 0;
  for (let y = Math.ceil(r.y * img.height) + 3; y < Math.floor((r.y + r.h) * img.height) - 3; y++) {
    for (let x = Math.ceil(r.x * img.width) + 3; x < Math.floor((r.x + r.w) * img.width) - 3; x++) {
      const i = (y * img.width + x) * 3;
      total++;
      if (img.rgb[i] === 0 && img.rgb[i + 1] === 0 && img.rgb[i + 2] === 0) black++;
    }
  }
  return total ? black / total : 0;
}

test('PNG export: single-page image → fresh PNG with only IHDR/IDAT/IEND, three passed checks, masks burned in', async ({ page, context }, testInfo) => {
  const net = recordNetwork(context);
  await openApp(page);
  await selectFixture(page, 'demo_contact.png');
  await waitForScan(page);
  const selected = boxes(page, { source: 'candidate' });
  const rects = [];
  for (let i = 0; i < (await selected.count()); i++) rects.push(await normalizedRect(page, selected.nth(i), 0));
  expect(rects.length).toBeGreaterThan(0);

  await page.getByTestId('header-export').click();
  await expect(page.getByTestId('export-format')).toBeVisible();
  await expect(page.getByTestId('format-pdf')).toBeChecked(); // PDF stays the default
  await page.getByTestId('format-png').check();
  await page.getByTestId('approve-checkbox').check();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-button').click()]);
  await expect(page.getByTestId('export-status')).toHaveAttribute('data-status', 'passed', { timeout: 60_000 });
  await expect(page.getByTestId('export-checks').locator('li')).toHaveCount(3);
  for (const id of ['structure', 'mask-pixels', 'decoded-pixels']) {
    await expect(page.locator(`[data-check="${id}"]`)).toHaveAttribute('data-passed', 'true');
  }
  expect(download.suggestedFilename()).toBe('demo_contact-redacted.png');
  await expect(page.getByTestId('download-link')).toHaveAttribute('download', 'demo_contact-redacted.png');
  await expectNoSuccessClaims(page);

  const path = testInfo.outputPath('demo_contact-redacted.png');
  await download.saveAs(path);
  const bytes = (await import('node:fs')).readFileSync(path);
  const img = readPng(bytes);
  expect(img.types).toEqual(['IHDR', 'IDAT', 'IEND']);
  for (const r of rects) expect(blackShare(img, r)).toBe(1);
  for (const v of fixture('demo_contact.png').pages[0]!.fields.map((f) => f.value)) expect(bytes.includes(Buffer.from(v))).toBe(false);
  expect(net.nonLoopback()).toEqual([]);

  // Leakage check with the app's own real OCR on the exported PNG.
  await page.getByTestId('review-done').click();
  await selectBuffer(page, 'demo_contact-redacted.png', 'image/png', bytes);
  await expect(page.getByTestId('doc-kind')).toHaveText('PNG');
  await waitForScan(page);
  expect(Number(await page.getByTestId('ocr-words-0').textContent())).toBeGreaterThan(10);
  await expect(page.getByTestId('candidate-item')).toHaveCount(0);
});

test('PNG export is not offered for a multi-page PDF (PDF output only)', async ({ page }) => {
  await openApp(page);
  await selectFixture(page, 'demo_two_pages.pdf');
  await waitForScan(page);
  await page.getByTestId('header-export').click();
  await expect(page.getByTestId('review-dialog')).toBeVisible();
  await expect(page.getByTestId('export-format')).toHaveCount(0);
});

test('PNG export with an omitted mask (fault build) is blocked by the PNG pixel checks', async ({ page }) => {
  let downloads = 0;
  page.on('download', () => downloads++);
  await openApp(page, 'http://127.0.0.1:4174/?pds-test-fault=skip-first-mask');
  await selectFixture(page, 'demo_contact.png');
  await waitForScan(page);
  await page.getByTestId('header-export').click();
  await page.getByTestId('format-png').check();
  await page.getByTestId('approve-checkbox').check();
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-status')).toHaveAttribute('data-status', 'failed', { timeout: 60_000 });
  await expect(page.locator('[data-check="structure"]')).toHaveAttribute('data-passed', 'true');
  await expect(page.locator('[data-check="mask-pixels"]')).toHaveAttribute('data-passed', 'false');
  await expect(page.locator('[data-check="decoded-pixels"]')).toHaveAttribute('data-passed', 'false');
  await expect(page.getByTestId('download-link')).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(downloads).toBe(0);
});
