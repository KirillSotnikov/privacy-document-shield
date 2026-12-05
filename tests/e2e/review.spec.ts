/** W4-T10 review masks and approval invalidation; W4-T12 no export. */
import { expect, test } from '@playwright/test';
import { expectLoaded, expectNoSuccessClaims, openApp, runOcrAndWait, selectFixture } from './helpers';

test.beforeEach(async ({ page }) => {
  await openApp(page);
  await selectFixture(page, 'demo_contact.png');
  await expectLoaded(page);
  await runOcrAndWait(page);
});

const approval = (page: import('@playwright/test').Page) => page.getByTestId('approval-status');

test('add from suggestions, approve, then edits invalidate approval', async ({ page }) => {
  await page.getByRole('button', { name: 'Mask all suggestions on this page' }).click();
  await expect(page.getByTestId('mask-box')).toHaveCount(3);
  await expect(approval(page)).toHaveAttribute('data-approval', 'not-approved');

  await page.getByRole('button', { name: 'Approve masks' }).click();
  await expect(approval(page)).toHaveAttribute('data-approval', 'approved');
  await expect(page.getByTestId('export-button')).toBeEnabled(); // export requires the current approval

  // Keyboard move invalidates.
  const first = page.getByTestId('mask-box').first();
  const before = await first.boundingBox();
  await first.focus();
  await page.keyboard.press('ArrowRight');
  await expect(approval(page)).toHaveAttribute('data-approval', 'invalidated');
  await expect(approval(page)).toContainText('Approval invalidated');
  await expect(page.getByTestId('export-button')).toBeDisabled();
  expect((await first.boundingBox())!.x).toBeGreaterThan(before!.x);

  // Re-approve, then pointer resize invalidates.
  await page.getByRole('button', { name: 'Approve masks' }).click();
  await expect(approval(page)).toHaveAttribute('data-approval', 'approved');
  const handle = page.getByTestId('mask-resize-handle').nth(1);
  const hb = (await handle.boundingBox())!;
  const mask2Before = (await page.getByTestId('mask-box').nth(1).boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + 60, hb.y + 25, { steps: 5 });
  await page.mouse.up();
  await expect(approval(page)).toHaveAttribute('data-approval', 'invalidated');
  const mask2After = (await page.getByTestId('mask-box').nth(1).boundingBox())!;
  expect(mask2After.width).toBeGreaterThan(mask2Before.width + 30);

  // Re-approve, then delete invalidates.
  await page.getByRole('button', { name: 'Approve masks' }).click();
  await page.getByRole('button', { name: 'Delete mask 3' }).click();
  await expect(page.getByTestId('mask-box')).toHaveCount(2);
  await expect(approval(page)).toHaveAttribute('data-approval', 'invalidated');
});

test('manual mask: add, move by drag, delete with keyboard', async ({ page }) => {
  await page.getByRole('button', { name: 'Add manual mask' }).click();
  const mask = page.getByTestId('mask-box');
  await expect(mask).toHaveCount(1);
  const b = (await mask.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 - 80, b.y + b.height / 2 + 40, { steps: 5 });
  await page.mouse.up();
  const a = (await mask.boundingBox())!;
  expect(a.x).toBeLessThan(b.x - 50);
  expect(a.y).toBeGreaterThan(b.y + 20);
  await mask.focus();
  await page.keyboard.press('Delete');
  await expect(mask).toHaveCount(0);
});

test('masks are clamped to the page when dragged off it', async ({ page }) => {
  await page.getByRole('button', { name: 'Add manual mask' }).click();
  const mask = page.getByTestId('mask-box');
  const wrapper = (await page.getByTestId('page-wrapper').boundingBox())!;
  const b = (await mask.boundingBox())!;
  await page.mouse.move(b.x + 5, b.y + 5);
  await page.mouse.down();
  await page.mouse.move(b.x + 5 + 2000, b.y + 5 + 2000, { steps: 4 });
  await page.mouse.up();
  const a = (await mask.boundingBox())!;
  expect(a.x + a.width).toBeLessThanOrEqual(wrapper.x + wrapper.width + 1);
  expect(a.y + a.height).toBeLessThanOrEqual(wrapper.y + wrapper.height + 1);
});

test('export is gated on approval of the current masks; no misleading claims', async ({ page }) => {
  const exportButton = page.getByRole('button', { name: 'Export masked PDF' });
  await expect(exportButton).toBeDisabled();
  await page.getByRole('button', { name: 'Mask all suggestions on this page' }).click();
  await expect(exportButton).toBeDisabled();
  await expect(page.getByTestId('export-reason')).toHaveText('Approve the current masks to enable export.');
  await page.getByRole('button', { name: 'Approve masks' }).click();
  await expect(exportButton).toBeEnabled();
  await page.getByTestId('mask-box').first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(exportButton).toBeDisabled();
  await expect(page.getByTestId('export-reason')).toHaveText('Masks changed after approval. Approve again to enable export.');
  expect(await page.locator('a[download]').count()).toBe(0);
  await expectNoSuccessClaims(page);
});

test('reset clears masks and approval', async ({ page }) => {
  await page.getByRole('button', { name: 'Mask all suggestions on this page' }).click();
  await page.getByRole('button', { name: 'Approve masks' }).click();
  await page.getByRole('button', { name: 'Reset session' }).click();
  await expect(page.getByTestId('mask-box')).toHaveCount(0);
  await expect(page.getByTestId('mask-list').locator('li')).toHaveCount(0);
  await expect(approval(page)).toHaveAttribute('data-approval', 'not-approved');
});
