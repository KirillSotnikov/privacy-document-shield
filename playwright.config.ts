import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests run against the PRODUCTION build served by `vite preview` on
 * 127.0.0.1:4173 (build first: `npm run build`, done by `npm run test:e2e`),
 * so dev-server HMR traffic is never confused with application egress.
 *
 * Projects
 *  - chromium: all functional, privacy and negative tests.
 *  - firefox:  the same suite in Playwright's Firefox build.
 *  - offline:  cold OCR run with OS-level egress blocked; run only through
 *              `npm run test:offline` (Linux network namespace).
 *  - evidence: UX screenshots with synthetic fixtures → docs/evidence/ux/
 *              (`npm run test:evidence`).
 *
 * A second server on 127.0.0.1:4174 serves dist-test-faults/, a separate
 * bundle with the export fault-injection hook (tests/e2e/fault.spec.ts).
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'off', // traces would capture document content; keep test artifacts minimal
    screenshot: 'off',
    video: 'off',
  },
  webServer: [
    {
      command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // Fault-injection bundle for negative export tests only (Scenario G): `npm run build:test-faults`.
      // --bypass-lock: Vite 8 otherwise refuses a second preview process for the same project.
      command: 'npx vite preview --outDir dist-test-faults --host 127.0.0.1 --port 4174 --strictPort --bypass-lock',
      url: 'http://127.0.0.1:4174',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
  projects: [
    {
      name: 'chromium',
      testIgnore: /(offline|evidence)\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // Same functional/privacy/negative suite in Firefox (PDS-N04 portability).
      name: 'firefox',
      testIgnore: /(offline|evidence)\.spec\.ts/,
      use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'evidence',
      testMatch: /evidence\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'offline',
      testMatch: /offline\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } },
    },
  ],
});
