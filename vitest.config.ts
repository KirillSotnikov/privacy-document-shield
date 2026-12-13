import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: ['tests/unit/**/*.test.ts'],
        },
      },
      {
        // Real Tesseract OCR (Node build of tesseract.js, local traineddata from
        // node_modules). No mocks. Slower, so it is a separate project.
        test: {
          name: 'ocr-node',
          environment: 'node',
          include: ['tests/integration/**/*.test.ts'],
          testTimeout: 120_000,
          hookTimeout: 120_000,
        },
      },
      {
        // Detection benchmark on the generated synthetic corpus (real OCR, cached).
        // Not part of `npm test`; run with `npm run bench:detection`.
        test: {
          name: 'benchmark',
          environment: 'node',
          include: ['tests/benchmark/**/*.bench.test.ts'],
          testTimeout: 600_000,
          hookTimeout: 1_800_000,
        },
      },
    ],
  },
});
