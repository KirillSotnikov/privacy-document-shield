/**
 * Browser tests (production build): upload screen, intake validation,
 * automatic real local OCR + detection after import (no "Run OCR" step),
 * box geometry across viewports/zoom/DPR, cancellation, reset and stale
 * results (Scenario F).
 */
import { expect, test } from '@playwright/test';
import { makeHugeHeaderPng, readFixture } from '../helpers/fixtures';
import {
  boxes,
  candidateTexts,
  expectCandidatesEqualFixture,
  expectHighlightsMatch,
  expectOpened,
  openApp,
  selectBuffer,
  selectFixture,
  waitForScan,
} from './helpers';

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test.describe('upload screen and import', () => {
  test('home screen: one task, real formats and limits, one privacy statement', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1, name: 'Redact a document' })).toBeVisible();
    await expect(page.getByText('Remove sensitive information from PDFs and images.')).toBeVisible();
    await expect(page.getByTestId('dropzone')).toContainText('Drop your file here');
    await expect(page.getByTestId('choose-document')).toHaveText('Choose file');
    await expect(page.getByTestId('formats')).toHaveText('PDF, PNG, JPG · Up to 20 MB');
    // Extra restrictions are available as the requirements tooltip (accessible description).
    const tip = page.getByRole('button', { name: 'File requirements' });
    await expect(tip).toHaveAccessibleDescription(/PDFs up to 10 pages\. Password-protected PDFs are not supported\./);
    await tip.focus();
    await expect(page.getByRole('tooltip')).toBeVisible();
    // The privacy statement appears exactly once; the header shows no badge on the home screen.
    await expect(page.getByText('Files are processed on your device, not uploaded.')).toHaveCount(1);
    await expect(page.getByTestId('local-indicator')).toHaveCount(0);
    await expect(page.getByText(/processed locally|never uploaded/i)).toHaveCount(0);
    // No document actions before a document is open.
    await expect(page.getByTestId('header-export')).toHaveCount(0);
  });

  test('drag and drop: hovering highlights the drop area, dropping opens and scans the file', async ({ page }) => {
    const bytes = readFixture('demo_contact.png');
    const dt = await page.evaluateHandle((data) => {
      const t = new DataTransfer();
      t.items.add(new File([new Uint8Array(data)], 'demo_contact.png', { type: 'image/png' }));
      return t;
    }, [...bytes]);
    const zone = page.getByTestId('dropzone');
    await zone.dispatchEvent('dragenter', { dataTransfer: dt });
    await expect(zone).toHaveAttribute('data-over', 'true');
    await expect(zone).toContainText('Release to open');
    await zone.dispatchEvent('dragleave', { dataTransfer: dt });
    await expect(zone).toHaveAttribute('data-over', 'false');
    // Dropping anywhere on the home screen works, not only on the panel.
    await page.locator('main.home').dispatchEvent('drop', { dataTransfer: dt });
    await expectOpened(page, { kind: 'PNG', pages: 1, raster: '1530 × 1980' });
    await waitForScan(page);
    await expect(page.getByTestId('candidate-item')).toHaveCount(4);
    await expect(page.getByTestId('local-indicator')).toHaveText('On this device');
  });

  test('clicking anywhere in the drop area opens the file chooser', async ({ page }) => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByText('Drop your file here').click();
    await chooser;
  });

  test('a dropped invalid file shows a clear error and the home screen stays usable', async ({ page }) => {
    const dt = await page.evaluateHandle(() => {
      const t = new DataTransfer();
      t.items.add(new File(['not an image'], 'notes.png', { type: 'image/png' }));
      return t;
    });
    await page.getByTestId('dropzone').dispatchEvent('drop', { dataTransfer: dt });
    await expect(page.getByTestId('intake-error')).toBeVisible();
    await expect(page.getByTestId('intake-error')).toHaveAttribute('role', 'alert');
    await expect(page.getByTestId('choose-document')).toBeEnabled();
  });

  test('PNG opens with the real decoded raster and is scanned automatically', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await expectOpened(page, { kind: 'PNG', pages: 1, raster: '1530 × 1980' });
    await expect(page.getByTestId('doc-name')).toHaveText('demo_contact.png');
    // The displayed raster holds real decoded pixels (a display copy, not blank).
    const dark = await page.locator('[data-testid=page-surface] canvas').evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i]! < 128) n++;
      return n;
    });
    expect(dark).toBeGreaterThan(1000);
    // No manual OCR button exists any more; scanning starts by itself.
    await expect(page.getByRole('button', { name: /Run OCR/ })).toHaveCount(0);
    await waitForScan(page);
    await expect(page.getByTestId('scan-status-text')).toHaveText('1 of 1 page scanned');
    await expect(page.getByTestId('detected-count')).toHaveText('4');
    await expect(page.getByTestId('selected-count')).toHaveText('4');
    await expectCandidatesEqualFixture(page, 'demo_contact.png', 0);
    await expectHighlightsMatch(page, 'demo_contact.png', 0);
    expect(Number(await page.getByTestId('ocr-words-0').textContent())).toBeGreaterThan(10);
    await expect(page.getByTestId('toast')).toContainText('1 of 1 page scanned · 4 potentially sensitive fields found.');
  });

  test('alternate JPEG gives different, correct results (no hard-coding)', async ({ page }) => {
    await selectFixture(page, 'demo_contact_alt.jpg');
    await expectOpened(page, { kind: 'JPEG' });
    await waitForScan(page);
    await expectCandidatesEqualFixture(page, 'demo_contact_alt.jpg', 0);
    await expectHighlightsMatch(page, 'demo_contact_alt.jpg', 0);
    const texts = (await candidateTexts(page)).map((c) => c.text);
    for (const v of ['alex@example.com', '(202) 555-0142', '1995-05-14']) expect(texts).not.toContain(v);
  });

  test('single-page documents hide the page sidebar by default; it can be shown', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await expectOpened(page);
    await expect(page.getByTestId('page-thumb')).toHaveCount(0);
    await page.getByTestId('toggle-pages').click();
    await expect(page.getByTestId('page-thumb')).toHaveCount(1);
  });
});

test.describe('negative input', () => {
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
      await expect(page.locator('canvas')).toHaveCount(0);
      await expect(page.getByTestId('doc-meta')).toHaveCount(0);
      await expect(page.getByTestId('dropzone')).toBeVisible(); // user can try again right away
    });
  }

  test('a valid file after a rejection opens normally', async ({ page }) => {
    await selectBuffer(page, 'corrupt_image.png', 'image/png', readFixture('corrupt_image.png'));
    await expect(page.getByTestId('intake-error')).toBeVisible();
    await selectFixture(page, 'demo_contact.png');
    await expectOpened(page);
    await expect(page.getByTestId('intake-error')).toHaveCount(0);
  });
});

test.describe('box geometry', () => {
  test('suggestion boxes stay on their fields across viewport sizes and zoom levels', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await waitForScan(page);
    for (const vp of [
      { width: 1366, height: 768 },
      { width: 1920, height: 1080 },
      { width: 900, height: 1000 }, // stacked layout
    ]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(250);
      await expectHighlightsMatch(page, 'demo_contact.png', 0);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const action of ['zoom-in', 'zoom-in', 'fit-page', 'zoom-out', 'zoom-reset'] as const) {
      await page.getByTestId(action).click();
      await page.waitForTimeout(400); // re-render at the new resolution
      await expectHighlightsMatch(page, 'demo_contact.png', 0);
    }
    // Browser (CSS) zoom.
    await page.evaluate(() => {
      document.documentElement.style.zoom = '1.25';
    });
    await page.waitForTimeout(300);
    await expectHighlightsMatch(page, 'demo_contact.png', 0);
  });
});

test.describe('high-DPI', () => {
  test.use({ deviceScaleFactor: 2, viewport: { width: 1280, height: 900 } });
  test('boxes match at device pixel ratio 2', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await waitForScan(page);
    await expectHighlightsMatch(page, 'demo_contact.png', 0);
  });
});

test.describe('cancellation, reset and stale results', () => {
  test('stop scanning, then retry: the page is scanned with a fresh worker', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await expect(page.getByTestId('scan-status')).toHaveAttribute('data-in-progress', 'true');
    await page.getByTestId('cancel-scan').click();
    await expect(page.getByTestId('scan-status')).toHaveAttribute('data-in-progress', 'false');
    await expect(page.getByTestId('scan-status-text')).toHaveText('0 of 1 pages scanned · 1 page not scanned');
    await expect(page.getByTestId('page-attention')).toContainText('Page 1 was not scanned.');
    // A late result from the stopped job must not arrive.
    await page.waitForTimeout(3000);
    await expect(page.getByTestId('candidate-item')).toHaveCount(0);
    await expect(boxes(page)).toHaveCount(0);
    // The export path explains why it is blocked.
    await page.getByTestId('header-export').click();
    await expect(page.getByTestId('review-unscanned')).toContainText('Retry scanning or mark them for manual review');
    await expect(page.getByTestId('approve-checkbox')).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.getByTestId('retry-page').click();
    await waitForScan(page);
    await expectCandidatesEqualFixture(page, 'demo_contact.png', 0);
  });

  test('reset during scanning: nothing comes back afterwards', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await expect(page.getByTestId('scan-status')).toHaveAttribute('data-in-progress', 'true');
    await page.getByTestId('new-document').click();
    await page.getByTestId('confirm-discard').click();
    await expect(page.getByTestId('dropzone')).toBeVisible();
    await expect(page.getByTestId('announcer')).toContainText('Document closed');
    await page.waitForTimeout(4000);
    await expect(page.locator('canvas')).toHaveCount(0);
    await expect(page.getByTestId('candidate-item')).toHaveCount(0);
    await expect(page.getByTestId('doc-meta')).toHaveCount(0);
  });

  test('Scenario F: importing a second document during scanning never shows the first one’s results', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await expect(page.getByTestId('scan-status')).toHaveAttribute('data-in-progress', 'true');
    await selectFixture(page, 'demo_contact_alt.jpg');
    await expect(page.getByTestId('doc-kind')).toHaveText('JPEG');
    await waitForScan(page);
    await page.waitForTimeout(3000); // give a late result from the first document time to (wrongly) arrive
    await expectCandidatesEqualFixture(page, 'demo_contact_alt.jpg', 0);
    const texts = (await candidateTexts(page)).map((c) => c.text);
    for (const v of ['alex@example.com', '(202) 555-0142', '1995-05-14']) expect(texts).not.toContain(v);
    await expect(page.getByTestId('detected-count')).toHaveText('4');
    await expect(boxes(page)).toHaveCount(4);
  });

  test('new document asks for confirmation; keeping the document changes nothing', async ({ page }) => {
    await selectFixture(page, 'demo_contact.png');
    await waitForScan(page);
    await page.getByTestId('new-document').click();
    await expect(page.getByTestId('confirm-new')).toBeVisible();
    await page.getByRole('button', { name: 'Keep current document' }).click();
    await expect(page.getByTestId('confirm-new')).toBeHidden();
    await expect(boxes(page)).toHaveCount(4);
  });
});

test.describe('help and keyboard access', () => {
  test('Help opens from the keyboard, lists limitations and shortcuts, and Esc returns focus', async ({ page }) => {
    await openApp(page);
    const help = page.getByRole('button', { name: 'How it works and limitations' });
    await help.focus();
    await page.keyboard.press('Enter');
    const dlg = page.getByTestId('help-dialog');
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole('heading', { name: 'How Privacy Document Shield works' })).toBeVisible();
    await expect(dlg).toContainText('Limitations');
    await expect(dlg.getByTestId('help-files')).toContainText('Password-protected PDFs are not supported.');
    await expect(dlg).toContainText('Keyboard shortcuts');
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
    await expect(help).toBeFocused();
  });

  test('the main controls are reachable with Tab and have accessible names', async ({ page }) => {
    await openApp(page);
    await selectFixture(page, 'demo_contact.png');
    await waitForScan(page);
    const names = new Set<string>();
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const n = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return '';
        return (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 60);
      });
      if (n) names.add(n);
    }
    for (const expected of ['Export & Download', 'New document', 'Add redaction', 'Redacted preview']) {
      expect([...names].some((n) => n.includes(expected)), `${expected} reachable by Tab`).toBe(true);
    }
    // Every focusable control has a non-empty accessible name.
    const unnamed = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button, [role=button], input, a[href]')]
        .filter((el) => el.offsetParent !== null)
        .filter((el) => !(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.textContent?.trim() || el.closest('label')))
        .map((el) => el.outerHTML.slice(0, 80)),
    );
    expect(unnamed).toEqual([]);
  });
});
