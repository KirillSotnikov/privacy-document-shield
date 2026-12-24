/**
 * Fault injection for negative end-to-end tests (Scenario G: a mandatory
 * output check fails and the download must be blocked).
 *
 * Active ONLY in a bundle built with `vite build --mode test-faults` (vite.config.ts
 * defines VITE_PDS_TEST_FAULTS=1 for that mode only). In every other build `import.meta.env.VITE_PDS_TEST_FAULTS`
 * is undefined, the function returns undefined and the bundler removes the
 * branch; tests/unit/privacy-static.test.ts and the e2e suite assert that the
 * production bundle does not contain the hook.
 */
import type { ExportFault } from './exportMaskedPdf';

export function activeTestFault(): ExportFault | undefined {
  if (import.meta.env.VITE_PDS_TEST_FAULTS === '1') {
    return new URLSearchParams(window.location.search).get('pds-test-fault') === 'skip-first-mask'
      ? 'skip-first-mask'
      : undefined;
  }
  return undefined;
}

/**
 * Test-faults build only: `?pds-test-fault=appearance-check-fails` makes the
 * annotation/form appearance check fail on page 1, to prove that export is then
 * blocked (fail closed). Removed from every other build like activeTestFault.
 */
export function appearanceCheckFault(): boolean {
  if (import.meta.env.VITE_PDS_TEST_FAULTS === '1') {
    return new URLSearchParams(window.location.search).get('pds-test-fault') === 'appearance-check-fails';
  }
  return false;
}
