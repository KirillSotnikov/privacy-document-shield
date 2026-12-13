/**
 * Redaction review in the real browser: automatic drafts, deselect/restore on
 * the document and in the panel, category bulk actions across pages, manual
 * draw/move/resize/delete, undo/redo + shortcuts, zoom independence of the
 * stored geometry, and document-wide approval invalidation (Scenario E).
 */
import { expect, test, type Page } from '@playwright/test';
import {
  boxes,
  drawRedaction,
  expectDisclaimer,
  expectNoSuccessClaims,
  normalizedRect,
  openApp,
  selectFixture,
  surface,
  waitForScan,
  entitySel,
} from './helpers';

const item = (page: Page, category: string, pageIndex = 0) =>
  page.locator(`[data-testid=candidate-item]${entitySel(category)}[data-page="${pageIndex}"]`);
const approval = (page: Page) => page.getByTestId('approval-status');

async function openPng(page: Page) {
  await openApp(page);
  await selectFixture(page, 'demo_contact.png');
  await waitForScan(page);
}

test('detected values start as selected draft redactions (no "Add mask" step)', async ({ page }) => {
  await openPng(page);
  await expect(boxes(page, { source: 'candidate' })).toHaveCount(4);
  for (const b of await boxes(page).all()) await expect(b).toHaveAttribute('data-selected', 'true');
  await expect(page.getByTestId('candidate-summary')).toHaveText('4 of 4 selected for redaction');
  await expect(page.getByRole('button', { name: /Add mask/ })).toHaveCount(0);
  // Drafts are not approvals.
  await expect(approval(page)).toHaveAttribute('data-approval', 'not-approved');
  await expectDisclaimer(page);
  await expectNoSuccessClaims(page);
});

test('Scenario C (UI): deselect on the document, restore from the panel; both views stay in sync', async ({ page }) => {
  await openPng(page);
  const phoneBox = boxes(page, { category: 'phone' });
  await phoneBox.click();
  await expect(page.getByTestId('redaction-menu')).toBeVisible();
  await page.getByTestId('menu-deselect').click();
  await expect(phoneBox).toHaveAttribute('data-selected', 'false');
  await expect(item(page, 'phone')).toHaveAttribute('data-selected', 'false');
  await expect(item(page, 'phone').getByTestId('candidate-toggle')).not.toBeChecked();
  await expect(page.getByTestId('selected-count')).toHaveText('3');
  // Deselected suggestions stay identifiable on the page.
  await expect(phoneBox).toBeVisible();
  await expect(phoneBox).toHaveClass(/is-deselected/);

  await item(page, 'phone').getByTestId('candidate-toggle').check();
  await expect(phoneBox).toHaveAttribute('data-selected', 'true');
  await expect(page.getByTestId('selected-count')).toHaveText('4');

  // Keyboard: Enter on a focused suggestion toggles it.
  await boxes(page, { category: 'date' }).focus();
  await page.keyboard.press('Enter');
  await expect(item(page, 'date')).toHaveAttribute('data-selected', 'false');
  await page.keyboard.press('Enter');
  await expect(item(page, 'date')).toHaveAttribute('data-selected', 'true');
});

test('category and global bulk actions; clearing suggestions keeps manual redactions', async ({ page }) => {
  await openApp(page);
  await selectFixture(page, 'demo_two_pages.pdf');
  await waitForScan(page);
  // Category toggle spans pages ("Contact details" = e-mail + phone on both pages).
  await page.getByTestId('group-toggle-contact').uncheck();
  await expect(page.locator('[data-testid=candidate-item][data-entity="EMAIL_ADDRESS"][data-selected="false"]')).toHaveCount(2);
  await expect(boxes(page, { category: 'email' }).and(page.locator('[data-selected="false"]'))).toHaveCount(2);
  await expect(boxes(page, { category: 'phone' }).and(page.locator('[data-selected="false"]'))).toHaveCount(2);
  await expect(page.getByTestId('group-count-contact')).toHaveText('0/4');
  await expect(boxes(page, { category: 'date' }).and(page.locator('[data-selected="true"]'))).toHaveCount(2);
  await page.getByTestId('group-toggle-contact').check();
  await expect(page.getByTestId('group-count-contact')).toHaveText('4/4');

  await drawRedaction(page, 0, [0.3, 0.25], [0.6, 0.3]);
  await page.keyboard.press('Escape');
  await expect(boxes(page, { source: 'manual' })).toHaveCount(1);
  await page.getByTestId('clear-suggestions').click();
  await expect(page.locator('[data-testid=redaction-box][data-source="candidate"][data-selected="true"]')).toHaveCount(0);
  await expect(boxes(page, { source: 'manual' })).toHaveCount(1);
  await expect(page.getByTestId('selected-count')).toHaveText('1');
  await page.getByTestId('select-all').click();
  await expect(page.getByTestId('selected-count')).toHaveText('9');

  // By-page grouping lists the same findings per page.
  await page.getByTestId('group-by-page').click();
  await expect(page.getByTestId('page-group')).toHaveCount(2);
  await expect(page.locator('[data-testid=page-group][data-page="1"] [data-testid=candidate-item]')).toHaveCount(4);
});

test('manual redaction: draw, move, resize and delete directly on the page', async ({ page }) => {
  await openPng(page);
  await drawRedaction(page, 0, [0.3, 0.26], [0.55, 0.3]);
  await expect(page.getByTestId('redact-banner')).toBeVisible();
  const manual = boxes(page, { source: 'manual' });
  await expect(manual).toHaveCount(1);
  await expect(page.getByTestId('manual-item')).toHaveCount(1);
  const drawn = await normalizedRect(page, manual, 0);
  expect(drawn.x).toBeCloseTo(0.3, 2);
  expect(drawn.w).toBeCloseTo(0.25, 2);
  await page.keyboard.press('Escape'); // leave drawing mode
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');

  // Move.
  await manual.click();
  const b = (await manual.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 - 60, b.y + b.height / 2 + 40, { steps: 5 });
  await page.mouse.up();
  const moved = (await manual.boundingBox())!;
  expect(moved.x).toBeLessThan(b.x - 40);
  expect(moved.y).toBeGreaterThan(b.y + 25);
  expect(moved.width).toBeCloseTo(b.width, 0);

  // Resize from the south-east and north-west corners.
  const se = (await page.getByTestId('resize-se').boundingBox())!;
  await page.mouse.move(se.x + se.width / 2, se.y + se.height / 2);
  await page.mouse.down();
  await page.mouse.move(se.x + 80, se.y + 30, { steps: 5 });
  await page.mouse.up();
  const resized = (await manual.boundingBox())!;
  expect(resized.width).toBeGreaterThan(moved.width + 60);
  expect(resized.x).toBeCloseTo(moved.x, 0);
  const nw = (await page.getByTestId('resize-nw').boundingBox())!;
  await page.mouse.move(nw.x + nw.width / 2, nw.y + nw.height / 2);
  await page.mouse.down();
  await page.mouse.move(nw.x - 30, nw.y - 10, { steps: 5 });
  await page.mouse.up();
  expect((await manual.boundingBox())!.x).toBeLessThan(resized.x - 20);

  // Dragging off the page is clamped.
  const wrap = (await surface(page, 0).boundingBox())!;
  const c = (await manual.boundingBox())!;
  await page.mouse.move(c.x + 10, c.y + 10);
  await page.mouse.down();
  await page.mouse.move(c.x + 5000, c.y + 5000, { steps: 4 });
  await page.mouse.up();
  const clamped = (await manual.boundingBox())!;
  expect(clamped.x + clamped.width).toBeLessThanOrEqual(wrap.x + wrap.width + 1);
  expect(clamped.y + clamped.height).toBeLessThanOrEqual(wrap.y + wrap.height + 1);

  // Delete with the keyboard.
  await manual.focus();
  await page.keyboard.press('Delete');
  await expect(manual).toHaveCount(0);
  await expect(page.getByTestId('manual-item')).toHaveCount(0);
});

test('tiny accidental clicks in drawing mode do not create redactions', async ({ page }) => {
  await openPng(page);
  await drawRedaction(page, 0, [0.5, 0.6], [0.501, 0.6005]);
  await expect(boxes(page, { source: 'manual' })).toHaveCount(0);
});

test('undo/redo (buttons and shortcuts) restores selections, edits and deletions', async ({ page }) => {
  await openPng(page);
  await expect(page.getByTestId('undo')).toBeDisabled();
  // 1. deselect email
  await item(page, 'email').getByTestId('candidate-toggle').uncheck();
  // 2. draw manual
  await drawRedaction(page, 0, [0.3, 0.26], [0.55, 0.3]);
  await page.keyboard.press('Escape');
  // 3. move it with the keyboard
  const manual = boxes(page, { source: 'manual' });
  await manual.focus();
  const before = await normalizedRect(page, manual, 0);
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await normalizedRect(page, manual, 0)).x).toBeGreaterThan(before.x + 0.003);

  await page.getByTestId('viewer-scroll').click({ position: { x: 5, y: 5 } }); // focus outside any field
  await page.keyboard.press('Control+z'); // undo move
  await expect.poll(async () => (await normalizedRect(page, manual, 0)).x).toBeCloseTo(before.x, 3);
  await page.keyboard.press('Control+z'); // undo draw
  await expect(manual).toHaveCount(0);
  await page.getByTestId('undo').click(); // undo deselect
  await expect(item(page, 'email')).toHaveAttribute('data-selected', 'true');
  await expect(page.getByTestId('undo')).toBeDisabled();

  await page.keyboard.press('Control+Shift+z'); // redo deselect
  await expect(item(page, 'email')).toHaveAttribute('data-selected', 'false');
  await page.getByTestId('redo').click(); // redo draw
  await expect(manual).toHaveCount(1);
  await page.keyboard.press('Control+y'); // redo move
  await expect.poll(async () => (await normalizedRect(page, manual, 0)).x).toBeGreaterThan(before.x + 0.003);
  await expect(page.getByTestId('redo')).toBeDisabled();

  // Undo/redo shortcuts are ignored while typing in a field (none exist in the editor, so use a checkbox focus).
  await item(page, 'phone').getByTestId('candidate-toggle').focus();
  await page.keyboard.press('Control+z');
  await expect(manual).toHaveCount(1);
});

test('zooming changes the display only, never the stored redaction geometry', async ({ page }) => {
  await openPng(page);
  await drawRedaction(page, 0, [0.2, 0.62], [0.45, 0.66]);
  await page.keyboard.press('Escape');
  const manual = boxes(page, { source: 'manual' });
  const ref = await normalizedRect(page, manual, 0);
  const refPx = (await surface(page, 0).boundingBox())!.width;
  for (const action of ['zoom-in', 'zoom-in', 'fit-page', 'zoom-out', 'fit-width'] as const) {
    await page.getByTestId(action).click();
    await page.waitForTimeout(150);
    await manual.scrollIntoViewIfNeeded();
    const r = await normalizedRect(page, manual, 0);
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(Math.abs(r[k] - ref[k]), `${action} ${k}`).toBeLessThan(0.003);
  }
  await page.getByTestId('zoom-in').click();
  expect((await surface(page, 0).boundingBox())!.width).toBeGreaterThan(refPx);
});

test('redacted preview shows selected areas as solid black and hides deselected suggestions', async ({ page }) => {
  await openPng(page);
  await item(page, 'phone').getByTestId('candidate-toggle').uncheck();
  await page.getByTestId('mode-preview').click();
  await expect(page.getByTestId('preview-banner')).toContainText('This is a preview only');
  const email = boxes(page, { category: 'email' });
  await expect(email).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  await expect(boxes(page, { category: 'phone' })).toBeHidden();
  await expect(page.getByTestId('tool-redact')).toBeDisabled();
  await page.getByTestId('mode-review').click();
  await expect(boxes(page, { category: 'phone' })).toBeVisible();
});

test('Scenario E: confirming, then modifying a redaction invalidates the approval and blocks export', async ({ page }) => {
  await openPng(page);
  await page.getByTestId('header-export').click();
  await expect(page.getByTestId('export-button')).toBeDisabled();
  await expect(page.getByTestId('export-reason')).toHaveText('Confirm that you have reviewed the redactions.');
  await expect(page.getByTestId('sum-pages')).toHaveText('1');
  await expect(page.getByTestId('sum-scanned')).toHaveText('1');
  await expect(page.getByTestId('sum-unscanned')).toHaveText('0');
  await expect(page.getByTestId('sum-detected')).toHaveText('4');
  await expect(page.getByTestId('sum-auto')).toHaveText('4 of 4');
  await expect(page.getByTestId('sum-manual')).toHaveText('0');
  await expect(page.getByTestId('sum-pages-with')).toHaveText('1');
  await page.getByTestId('approve-checkbox').check();
  await expect(page.getByTestId('export-button')).toBeEnabled();
  await page.getByRole('button', { name: 'Keep reviewing' }).click();
  await expect(approval(page)).toHaveAttribute('data-approval', 'approved');

  // Modify one redaction (keyboard nudge on the email box).
  await boxes(page, { category: 'email' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(approval(page)).toHaveAttribute('data-approval', 'invalidated');
  await expect(approval(page)).toContainText('Redactions changed after you confirmed');

  await page.getByTestId('header-export').click(); // opens the review step instead of exporting
  await expect(page.getByTestId('approve-checkbox')).not.toBeChecked();
  await expect(page.getByTestId('review-invalidated')).toBeVisible();
  await expect(page.getByTestId('export-button')).toBeDisabled();
  await expect(page.getByTestId('export-reason')).toHaveText('Redactions changed after you confirmed them. Review and confirm again.');
  expect(await page.locator('a[download]').count()).toBe(0);

  // Every other kind of change invalidates too.
  for (const change of [
    async () => item(page, 'date').getByTestId('candidate-toggle').uncheck(),
    async () => page.getByTestId('undo').click(),
    async () => {
      await drawRedaction(page, 0, [0.3, 0.26], [0.55, 0.3]);
      await page.keyboard.press('Escape');
    },
  ]) {
    await page.getByTestId('approve-checkbox').check();
    await page.getByRole('button', { name: 'Keep reviewing' }).click();
    await expect(approval(page)).toHaveAttribute('data-approval', 'approved');
    await change();
    await expect(approval(page)).toHaveAttribute('data-approval', 'invalidated');
    await page.getByTestId('open-review').click();
  }
});

test('approval cannot be given with nothing selected', async ({ page }) => {
  await openPng(page);
  await page.getByTestId('clear-suggestions').click();
  await page.getByTestId('open-review').click();
  await expect(page.getByTestId('review-nothing')).toBeVisible();
  await expect(page.getByTestId('approve-checkbox')).toBeDisabled();
  await expect(page.getByTestId('export-reason')).toHaveText('Select or draw at least one redaction to export.');
});
