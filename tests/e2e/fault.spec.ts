/**
 * Scenario G — a mandatory output check fails, so no download is offered.
 *
 * Runs against the separate fault-injection bundle (dist-test-faults/, built
 * with `vite build --mode test-faults`, served on :4174). With
 * `?pds-test-fault=skip-first-mask` the sanitizer deliberately leaves one
 * selected region unpainted; the independent validator must detect this and
 * the app must block the normal download. The production bundle on :4173 has
 * no such hook (asserted below and in tests/unit/privacy-static.test.ts).
 */
import { expect, test } from '@playwright/test';
import { expectNoSuccessClaims, openApp, selectFixture, waitForScan } from './helpers';

const FAULT_URL = 'http://127.0.0.1:4174/?pds-test-fault=skip-first-mask';

test('Scenario G: a failed mandatory check blocks the download and explains why', async ({ page }) => {
  let downloads = 0;
  page.on('download', () => downloads++);
  await openApp(page, FAULT_URL);
  await selectFixture(page, 'demo_contact.png');
  await waitForScan(page);
  await page.getByTestId('header-export').click();
  await page.getByTestId('approve-checkbox').check();
  await page.getByTestId('export-button').click();

  await expect(page.getByTestId('export-status')).toHaveAttribute('data-status', 'failed', { timeout: 60_000 });
  await expect(page.getByTestId('export-blocked')).toContainText('A mandatory output check failed, so the file was not downloaded.');
  await expect(page.getByTestId('review-dialog').getByRole('heading', { name: 'Export blocked' })).toBeVisible();
  // The pixel checks catch the unpainted region; the structure checks still pass.
  await expect(page.locator('[data-check="mask-pixels"]')).toHaveAttribute('data-passed', 'false');
  await expect(page.locator('[data-check="rendered-pixels"]')).toHaveAttribute('data-passed', 'false');
  await expect(page.locator('[data-check="structure"]')).toHaveAttribute('data-passed', 'true');
  await expect(page.getByTestId('download-link')).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(downloads).toBe(0);
  await expectNoSuccessClaims(page);
  await expect(page.getByTestId('announcer')).toContainText('Export blocked');
});

test('the production bundle ignores the fault parameter', async ({ page }, testInfo) => {
  await openApp(page, '/?pds-test-fault=skip-first-mask');
  await selectFixture(page, 'demo_contact.png');
  await waitForScan(page);
  await page.getByTestId('header-export').click();
  await page.getByTestId('approve-checkbox').check();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-button').click()]);
  await expect(page.getByTestId('export-status')).toHaveAttribute('data-status', 'passed', { timeout: 60_000 });
  expect(download.suggestedFilename()).toBe('demo_contact-redacted.pdf');
  void testInfo;
});
