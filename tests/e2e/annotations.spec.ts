/**
 * Visible annotation and form-field appearances (release 0.2.0-rc.2; E2 e2_04).
 *
 * Fixture fixtures/synthetic/week6/annotated_form.pdf: page text (an e-mail),
 * two FreeText comments (one with, one without an appearance stream), a filled
 * text field, a sticky-note comment whose text is not drawn, a Hidden-flag
 * FreeText and a borderless link.
 *
 * Asserted:
 *  - the drawn areas are found, outlined and listed; hidden ones are not;
 *  - detection reads text drawn by annotations (same raster as preview and export);
 *  - export needs a decision: redact the areas, or confirm that they stay visible;
 *  - "Redact all areas" masks them, and they are solid black in PDF and PNG output;
 *  - if the check fails, export is blocked (fault-injection bundle only).
 */
import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { join } from 'node:path';
import { ROOT } from '../helpers/fixtures';
import { blackFraction, decodeImagePdf, drawRedaction, normalizedRect, openApp, recordNetwork, selectBuffer, waitForScan } from './helpers';

const FIXTURE = readFileSync(join(ROOT, 'fixtures/synthetic/week6/annotated_form.pdf'));
const FIXTURE_SHA256 = 'a84afe05ba3da1d08ad61ea38a6ad504c3d9dd12b975542323c12d4e3128e762';
const FAULT_URL = 'http://127.0.0.1:4174/?pds-test-fault=appearance-check-fails';

test.beforeAll(() => {
  expect(createHash('sha256').update(FIXTURE).digest('hex')).toBe(FIXTURE_SHA256);
});

async function openFixture(page: Page) {
  await selectBuffer(page, 'annotated_form.pdf', 'application/pdf', FIXTURE);
  await waitForScan(page);
  await expect(page.getByTestId('appearance-panel')).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
}

async function outlineRects(page: Page) {
  const outlines = page.getByTestId('appearance-outline');
  const rects = [];
  for (let i = 0; i < (await outlines.count()); i++) rects.push(await normalizedRect(page, outlines.nth(i), 0));
  return rects;
}

async function exportWith(page: Page, format: 'pdf' | 'png') {
  await page.getByTestId('header-export').click();
  await expect(page.getByTestId('review-dialog')).toBeVisible();
  if (format === 'png') await page.getByTestId('format-png').check();
  const approve = page.getByTestId('approve-checkbox');
  if (!(await approve.isChecked())) await approve.check();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-button').click()]);
  await expect(page.getByTestId('export-status')).toHaveAttribute('data-status', 'passed', { timeout: 60_000 });
  const path = test.info().outputPath(download.suggestedFilename());
  await download.saveAs(path);
  return readFileSync(path);
}

function decodePng(bytes: Buffer) {
  const idat: Buffer[] = [];
  let width = 0;
  let height = 0;
  for (let o = 8; o < bytes.length; ) {
    const len = bytes.readUInt32BE(o);
    const type = bytes.subarray(o + 4, o + 8).toString('latin1');
    const data = bytes.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') [width, height] = [data.readUInt32BE(0), data.readUInt32BE(4)];
    if (type === 'IDAT') idat.push(data);
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) rgb.set(raw.subarray(y * (width * 3 + 1) + 1, (y + 1) * (width * 3 + 1)), y * width * 3);
  return { width, height, rgb };
}

test('drawn annotation and form areas are found, outlined and listed; text they draw is detected', async ({ page, context }) => {
  const net = recordNetwork(context);
  await openApp(page);
  await openFixture(page);
  // Two FreeText comments and the filled text field draw on the page. The Hidden-flag
  // comment, the sticky-note text and the borderless link do not.
  await expect(page.getByTestId('appearance-outline')).toHaveCount(3);
  await expect(page.locator('[data-testid=appearance-outline][data-kind=form-field]')).toHaveCount(1);
  await expect(page.getByTestId('appearance-panel')).toContainText('Page 1: Text box comment, Text box comment, Form field (text field)');
  // Detection ran on the same raster: values drawn by the comments are suggested.
  const panel = page.getByTestId('sensitive-panel');
  await expect(panel).toContainText('(202) 555-0187');
  await expect(panel).toContainText('jordan@example.org');
  await expect(panel).not.toContainText('HIDDEN-SEED-0603');
  // Undrawn comment text is reported as hidden content, without its value.
  await page.getByTestId('hidden-info-toggle').click();
  await expect(page.locator('[data-testid=hidden-item][data-kind=pdf-annotations]')).toContainText('not drawn on the page is not exported');
  await expect(page.getByTestId('hidden-info')).not.toContainText('NOTE-SEED-0602');
  expect(net.nonLoopback()).toEqual([]);
  expect(net.websockets).toEqual([]);
});

test('export requires a decision; keeping the areas visible needs an explicit confirmation that resets when they change', async ({ page }) => {
  await openApp(page);
  await openFixture(page);
  await page.getByTestId('header-export').click();
  const warning = page.getByTestId('appearance-warning');
  await expect(warning).toHaveAttribute('data-uncovered', '3');
  await expect(warning).toContainText('will stay visible in the export');
  await expect(warning).toContainText('cannot tell whether these areas contain sensitive information');
  await page.getByTestId('approve-checkbox').check();
  await expect(page.getByTestId('export-button')).toBeDisabled();
  await expect(page.getByTestId('export-reason')).toContainText('Redact the visible annotation and form areas, or confirm');
  await page.getByTestId('appearance-ack-checkbox').check();
  await expect(page.getByTestId('export-button')).toBeEnabled();

  // Covering one area changes the uncovered set, so the confirmation no longer applies.
  await page.getByRole('button', { name: 'Keep reviewing' }).click();
  const rects = await outlineRects(page);
  const r = rects[0]!;
  await drawRedaction(page, 0, [r.x - 0.01, r.y - 0.01], [r.x + r.w + 0.01, r.y + r.h + 0.01]);
  await expect(page.locator('[data-testid=redaction-box][data-source=manual]')).toHaveCount(1);
  await page.getByTestId('header-export').click();
  await expect(page.getByTestId('appearance-warning')).toHaveAttribute('data-uncovered', '2');
  await expect(page.getByTestId('appearance-ack-checkbox')).not.toBeChecked();

  // Confirm and export: the kept areas are visible (not black) in the output.
  await page.getByTestId('appearance-ack-checkbox').check();
  await page.getByTestId('approve-checkbox').check();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-button').click()]);
  await expect(page.getByTestId('export-status')).toHaveAttribute('data-status', 'passed', { timeout: 60_000 });
  const img = decodeImagePdf(readFileSync(await download.path()))[0]!;
  expect(blackFraction(img, rects[0]!)).toBeGreaterThan(0.99);
  for (const kept of rects.slice(1)) expect(blackFraction(img, kept)).toBeLessThan(0.5);
});

for (const format of ['pdf', 'png'] as const) {
  test(`"Redact all areas" covers every drawn area; they are solid black in the ${format.toUpperCase()} output`, async ({ page }) => {
    await openApp(page);
    await openFixture(page);
    const rects = await outlineRects(page);
    expect(rects).toHaveLength(3);
    await page.getByTestId('appearance-panel-redact').click();
    await expect(page.getByTestId('appearance-panel-covered')).toBeVisible();
    await expect(page.locator('[data-testid=redaction-box][data-source=manual]')).toHaveCount(3);
    await page.getByTestId('header-export').click();
    await expect(page.getByTestId('appearance-covered')).toContainText('All 3 annotation or form areas');
    await expect(page.getByTestId('appearance-ack-checkbox')).toHaveCount(0);
    await page.getByRole('button', { name: 'Keep reviewing' }).click();
    const bytes = await exportWith(page, format);
    const img = format === 'pdf' ? decodeImagePdf(bytes)[0]! : decodePng(bytes);
    for (const r of rects) expect(blackFraction(img, r)).toBeGreaterThan(0.99);
  });
}

test('fail closed: when the annotation check fails, export is blocked (fault-injection bundle)', async ({ page }) => {
  let downloads = 0;
  page.on('download', () => downloads++);
  await openApp(page, FAULT_URL);
  await selectBuffer(page, 'annotated_form.pdf', 'application/pdf', FIXTURE);
  await waitForScan(page);
  await expect(page.getByTestId('appearance-panel')).toHaveAttribute('data-status', 'failed');
  await page.getByTestId('header-export').click();
  await expect(page.getByTestId('appearance-failed')).toContainText('Export is blocked');
  await page.getByTestId('approve-checkbox').check();
  await expect(page.getByTestId('export-button')).toBeDisabled();
  await expect(page.getByTestId('export-reason')).toContainText('could not be checked');
  expect(downloads).toBe(0);
});
