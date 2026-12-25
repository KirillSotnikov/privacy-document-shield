/**
 * Static privacy checks over the application source (W4-05). These complement,
 * not replace, the browser network/storage tests in tests/e2e.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { localOcrAssetUrls } from '../../src/modules/ocr/ocrEngine';
import configFn, { CONTENT_SECURITY_POLICY } from '../../vite.config';
import type { UserConfig } from 'vite';

const resolveConfig = (mode: string) =>
  (configFn as unknown as (env: { mode: string; command: 'build' | 'serve' }) => UserConfig)({ mode, command: 'build' });
const config = resolveConfig('production');
import { ROOT } from '../helpers/fixtures';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const sources = walk(join(ROOT, 'src')).map((p) => ({ p, s: readFileSync(p, 'utf8') }));

describe('application source', () => {
  it('contains no remote URLs', () => {
    for (const { p, s } of sources) expect(s, p).not.toMatch(/(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}\//i);
    expect(readFileSync(join(ROOT, 'index.html'), 'utf8')).not.toMatch(/https?:\/\//);
  });
  it('uses no persistence, network or logging APIs', () => {
    const banned = [
      /localStorage/, /sessionStorage/, /indexedDB/, /serviceWorker/, /caches\./, /document\.cookie/,
      /\bfetch\(/, /XMLHttpRequest/, /WebSocket/, /sendBeacon/, /\bconsole\./, /dangerouslySetInnerHTML/,
      /\beval\(/, /new Function\(/, /innerHTML/,
    ];
    for (const { p, s } of sources) for (const re of banned) expect(s, `${p} ${re}`).not.toMatch(re);
  });
});

describe('local OCR assets', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'scripts', 'asset-manifest.json'), 'utf8'));
  it('pins worker, core builds and English model with SHA-256', () => {
    for (const k of [
      'tesseract/worker.min.js',
      'tesseract-core/tesseract-core-relaxedsimd-lstm.wasm.js',
      'tesseract-core/tesseract-core-simd-lstm.wasm.js',
      'tesseract-core/tesseract-core-lstm.wasm.js',
      'tessdata/eng.traineddata.gz',
    ]) {
      expect(manifest.files[k], k).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(manifest.versions['tesseract.js']).toBe(
      JSON.parse(readFileSync(join(ROOT, 'node_modules/tesseract.js/package.json'), 'utf8')).version,
    );
  });
  it('resolves OCR asset URLs to absolute same-origin URLs', () => {
    const u = localOcrAssetUrls('http://127.0.0.1:4173/');
    expect(u).toEqual({
      workerPath: 'http://127.0.0.1:4173/vendor/tesseract/worker.min.js',
      corePath: 'http://127.0.0.1:4173/vendor/tesseract-core/',
      langPath: 'http://127.0.0.1:4173/vendor/tessdata/',
    });
  });
});

describe('export fault-injection hook (negative tests only)', () => {
  it('is only enabled for the dedicated test-faults build mode', () => {
    // rc.2: every build defines only the app version; the fault flag exists in test-faults mode alone.
    const version = { 'import.meta.env.VITE_PDS_VERSION': JSON.stringify(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version) };
    expect(config.define ?? {}).toEqual(version);
    expect(resolveConfig('development').define ?? {}).toEqual(version);
    expect(resolveConfig('test-faults').define).toEqual({ ...version, 'import.meta.env.VITE_PDS_TEST_FAULTS': '"1"' });
  });
  it('is not present in the production bundle', () => {
    const dist = join(ROOT, 'dist', 'assets');
    let files: string[];
    try {
      files = readdirSync(dist).filter((f) => f.endsWith('.js'));
    } catch {
      // No production build in this checkout (unit-only run before `npm run build`).
      // C-3: the post-build gate sets PDS_REQUIRE_DIST=1 (CI step "Bundle privacy
      // assertions (post-build)"), so a missing build can no longer pass silently there.
      if (process.env.PDS_REQUIRE_DIST === '1') throw new Error('dist/assets is missing: run `npm run build` before the post-build privacy gate');
      return;
    }
    expect(files.length, 'production bundle contains JavaScript').toBeGreaterThan(0);
    for (const f of files) expect(readFileSync(join(dist, f), 'utf8'), f).not.toContain('pds-test-fault');
  });
});

describe('server and CSP configuration', () => {
  it('binds dev and preview servers to loopback only', () => {
    expect(config.server?.host).toBe('127.0.0.1');
    expect(config.preview?.host).toBe('127.0.0.1');
  });
  it('restricts connections to the app origin and forbids eval', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'self'");
    expect(CONTENT_SECURITY_POLICY).not.toContain("'unsafe-eval'");
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/https?:/);
  });
});
