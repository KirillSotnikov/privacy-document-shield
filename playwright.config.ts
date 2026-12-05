import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests run against the PRODUCTION build served by `vite preview` on
 * 127.0.0.1:4173 (build first: `npm run build`, done by `npm run test:e2e`),
 * so dev-server HMR traffic is never confused with application egress.
 *
 * Projects
 *  - chromium: all functional, privacy and negative tests.
 *  - offline:  cold OCR run with OS-level egress blocked; run only through
 *              `npm run test:offline` (Linux network namespace).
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
  webServer: {
    command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 60_000,
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /offline\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } },
    },
    {
      name: 'offline',
      testMatch: /offline\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } },
    },
  ],
});
