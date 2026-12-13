/**
 * UX evidence: screenshots of the real UI with SYNTHETIC fixtures only, written
 * to docs/evidence/ux/. Run with `npm run test:evidence` (separate Playwright
 * project, not part of the functional gate).
 */
import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { ROOT, readFixture } from '../helpers/fixtures';
import { boxes, drawRedaction, openApp, selectBuffer, selectFixture, surface, waitForScan } from './helpers';

const OUT = join(ROOT, 'docs', 'evidence', 'ux');
const shot = (page: Page, name: string) => page.screenshot({ path: join(OUT, `${name}.png`) });

test.use({ viewport: { width: 1440, height: 900 } });

test('01–09 main journey at 1440×900', async ({ page }) => {
  await openApp(page);
  await shot(page, '01-upload');

  await selectFixture(page, 'demo_two_pages.pdf');
  await expect(page.getByTestId('scan-status')).toHaveAttribute('data-in-progress', 'true');
  await expect(page.locator('[data-testid=page-view][data-page="0"]')).toHaveAttribute('data-rendered', 'true');
  await shot(page, '02-processing');

  await waitForScan(page);
  await page.waitForTimeout(500);
  await shot(page, '03-multipage-editor');

  await page.getByTestId('group-by-page').click();
  await page.locator('[data-testid=candidate-item][data-page="1"][data-entity="PHONE_NUMBER"] .finding-main').click();
  await page.waitForTimeout(300);
  await shot(page, '04-sidebar-navigate-by-page');
  await page.getByTestId('group-by-category').click();

  await page.getByTestId('page-thumb').first().click();
  await boxes(page, { page: 0, category: 'date' }).click();
  await page.getByTestId('menu-deselect').click();
  await drawRedaction(page, 0, [0.3, 0.255], [0.6, 0.305]);
  // Live drag preview.
  const b = (await surface(page, 0).boundingBox())!;
  await page.mouse.move(b.x + 0.3 * b.width, b.y + 0.62 * b.height);
  await page.mouse.down();
  await page.mouse.move(b.x + 0.62 * b.width, b.y + 0.66 * b.height, { steps: 5 });
  await shot(page, '05-manual-redaction-drawing');
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await boxes(page, { source: 'manual' }).first().click();
  await shot(page, '06-redaction-selected-context-menu');

  await page.getByTestId('mode-preview').click();
  await page.waitForTimeout(200);
  await shot(page, '07-redacted-preview');
  await page.getByTestId('mode-review').click();

  await page.getByTestId('header-export').click();
  await page.getByTestId('approve-checkbox').check();
  await shot(page, '08-review-confirmed');
  await Promise.all([page.waitForEvent('download'), page.getByTestId('export-button').click()]);
  await expect(page.getByTestId('export-status')).toHaveAttribute('data-status', 'passed', { timeout: 60_000 });
  await page.locator('details.checks > summary').click();
  await shot(page, '09-export-downloaded');
});

test('10 intake error state', async ({ page }) => {
  await openApp(page);
  await selectBuffer(page, 'corrupt_image.png', 'image/png', readFixture('corrupt_image.png'));
  await expect(page.getByTestId('intake-error')).toBeVisible();
  await shot(page, '10-error-invalid-file');
});

test('11 export blocked by a failed output check (fault build)', async ({ page }) => {
  await openApp(page, 'http://127.0.0.1:4174/?pds-test-fault=skip-first-mask');
  await selectFixture(page, 'demo_contact.png');
  await waitForScan(page);
  await page.getByTestId('header-export').click();
  await page.getByTestId('approve-checkbox').check();
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-status')).toHaveAttribute('data-status', 'failed', { timeout: 60_000 });
  await shot(page, '11-error-export-blocked');
});

test('12 unscanned page needs attention', async ({ page }) => {
  await openApp(page);
  await selectFixture(page, 'demo_two_pages.pdf');
  await expect(page.getByTestId('scan-status')).toHaveAttribute('data-in-progress', 'true');
  await page.getByTestId('cancel-scan').click();
  await expect(page.getByTestId('page-attention')).toHaveCount(2);
  await shot(page, '12-scan-stopped-attention');
});

test('13 no sensitive information detected', async ({ page }) => {
  await openApp(page);
  await selectFixture(page, 'unsafe_overlay_control.pdf');
  await waitForScan(page);
  await expect(page.getByTestId('no-findings')).toBeVisible();
  await shot(page, '13-no-findings');
});

test.describe('smaller desktop', () => {
  test.use({ viewport: { width: 1366, height: 768 } });
  test('14 editor at 1366×768', async ({ page }) => {
    await openApp(page);
    await selectFixture(page, 'demo_two_pages.pdf');
    await waitForScan(page);
    await page.waitForTimeout(500);
    // The primary action is reachable without scrolling.
    await expect(page.getByTestId('header-export')).toBeInViewport();
    await expect(page.getByTestId('open-review')).toBeInViewport();
    await shot(page, '14-editor-1366x768');
  });
});

test.describe('large desktop', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });
  test('15 editor at 1920×1080', async ({ page }) => {
    await openApp(page);
    await selectFixture(page, 'demo_contact.png');
    await waitForScan(page);
    await page.getByTestId('fit-page').click();
    await page.waitForTimeout(500);
    await shot(page, '15-editor-1920x1080-fit-page');
  });
});

test.describe('narrow window', () => {
  test.use({ viewport: { width: 900, height: 900 } });
  test('16 stacked layout', async ({ page }) => {
    await openApp(page);
    await selectFixture(page, 'demo_contact.png');
    await waitForScan(page);
    await page.waitForTimeout(400);
    await shot(page, '16-narrow-900');
  });
});

test.describe('home screen', () => {
  for (const [w, h] of [
    [1366, 768],
    [1920, 1080],
  ] as const) {
    test(`17 home at ${w}×${h}`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await openApp(page);
      await shot(page, `17-home-${w}x${h}`);
    });
  }
  test('18 home drag-over state', async ({ page }) => {
    await openApp(page);
    const dt = await page.evaluateHandle(() => {
      const t = new DataTransfer();
      t.items.add(new File(['x'], 'a.png', { type: 'image/png' }));
      return t;
    });
    await page.getByTestId('dropzone').dispatchEvent('dragenter', { dataTransfer: dt });
    await expect(page.getByTestId('dropzone')).toHaveAttribute('data-over', 'true');
    await page.waitForTimeout(250);
    await shot(page, '18-home-drag-over');
  });
});
