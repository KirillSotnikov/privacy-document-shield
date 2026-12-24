/**
 * Purpose presets in the browser (PDS-F10): General privacy (default) and
 * Rental application are non-binding suggestions. Switching changes only which
 * listed findings are pre-selected; nothing is hidden or rescanned, and the
 * user can still change every selection before confirming.
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../helpers/fixtures';
import { openApp, selectBuffer, waitForScan } from './helpers';

const RENTAL = readFileSync(join(ROOT, 'fixtures/synthetic/week6/rental_application.png'));

async function findings(page: Page) {
  const items = page.getByTestId('candidate-item');
  const out: { entity: string; selected: boolean }[] = [];
  for (let i = 0; i < (await items.count()); i++) {
    const it = items.nth(i);
    out.push({ entity: (await it.getAttribute('data-entity')) ?? '', selected: (await it.getAttribute('data-selected')) === 'true' });
  }
  return out.sort((a, b) => a.entity.localeCompare(b.entity));
}

async function applyProfile(page: Page, id: string) {
  await page.getByTestId('change-profile').click();
  await expect(page.getByTestId('profile-dialog')).toContainText('nothing is hidden');
  await page.getByTestId(`profile-${id}`).click();
  await page.getByTestId('profile-apply').click();
  await expect(page.getByTestId('profile-dialog')).toBeHidden();
}

test('General → Rental → General: same findings listed, Rental adds employment date and asset value to the pre-selection', async ({ page }) => {
  await openApp(page);
  await selectBuffer(page, 'rental_application.png', 'image/png', RENTAL);
  await waitForScan(page);
  await expect(page.getByTestId('profile-current')).toHaveText('General privacy');
  const general = await findings(page);
  expect(general.length).toBeGreaterThan(5);
  const sel = (fs: typeof general, e: string) => fs.filter((f) => f.entity === e).map((f) => f.selected);
  expect(sel(general, 'EMAIL_ADDRESS')).toEqual([true]);
  expect(sel(general, 'EMPLOYMENT_DATE')).toEqual([false]);
  expect(sel(general, 'ASSET_VALUE')).toEqual([false]);

  await applyProfile(page, 'rental');
  await expect(page.getByTestId('profile-current')).toHaveText('Rental application');
  const rental = await findings(page);
  expect(rental.map((f) => f.entity)).toEqual(general.map((f) => f.entity)); // nothing hidden, nothing added
  expect(sel(rental, 'EMPLOYMENT_DATE')).toEqual([true]);
  expect(sel(rental, 'ASSET_VALUE')).toEqual([true]);
  expect(sel(rental, 'EMAIL_ADDRESS')).toEqual([true]);
  // Experimental free-text findings stay suggestion-only in both presets.
  expect(sel(rental, 'EMPLOYER').every((s) => s === false)).toBe(true);

  // Non-binding: the user can still deselect a Rental pre-selection.
  const assets = page.locator('[data-testid=candidate-item][data-entity="ASSET_VALUE"]');
  await assets.getByTestId('candidate-toggle').click();
  await expect(assets).toHaveAttribute('data-selected', 'false');

  await applyProfile(page, 'general');
  const back = await findings(page);
  expect(back.map((f) => f.entity)).toEqual(general.map((f) => f.entity));
  expect(sel(back, 'EMPLOYMENT_DATE')).toEqual([false]);
});
