#!/usr/bin/env node
/**
 * Prepare the local runtime assets for OCR and PDF rendering.
 *
 * Network is used only by `npm ci` (registry download, verified against the
 * lockfile's `integrity` hashes). This script itself never touches the network:
 * it copies the exact files from node_modules into public/vendor/ and verifies
 * every file against the pinned SHA-256 values in scripts/asset-manifest.json.
 * At runtime the app loads these files from its own origin only.
 *
 * Usage:
 *   node scripts/prepare-assets.mjs                # verify sources, copy, verify copies
 *   node scripts/prepare-assets.mjs --verify-only  # verify public/vendor only
 *   node scripts/prepare-assets.mjs --print-hashes # maintainer: print current source hashes
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const nodeModules = join(root, 'node_modules');
const vendorDir = join(root, 'public', 'vendor');
const manifestPath = join(root, 'scripts', 'asset-manifest.json');

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** Files and directories to vendor. Directories are copied file by file. */
const SOURCES = [
  // Tesseract.js browser worker (must match the installed tesseract.js version).
  { from: 'tesseract.js/dist/worker.min.js', to: 'tesseract/worker.min.js' },
  { from: 'tesseract.js/LICENSE.md', to: 'tesseract/LICENSE.md', optional: true },
  // Tesseract core (LSTM-only builds; the worker picks relaxed-SIMD/SIMD/plain at runtime).
  { from: 'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', to: 'tesseract-core/tesseract-core-relaxedsimd-lstm.wasm.js' },
  { from: 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js', to: 'tesseract-core/tesseract-core-simd-lstm.wasm.js' },
  { from: 'tesseract.js-core/tesseract-core-lstm.wasm.js', to: 'tesseract-core/tesseract-core-lstm.wasm.js' },
  { from: 'tesseract.js-core/LICENSE', to: 'tesseract-core/LICENSE' },
  // English LSTM model (tessdata_best, integerized), gzip-compressed.
  { from: '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', to: 'tessdata/eng.traineddata.gz' },
  // PDF.js data files loaded by the PDF worker (fonts, CMaps, wasm image decoders).
  { from: 'pdfjs-dist/standard_fonts', to: 'pdfjs/standard_fonts/', dir: true },
  { from: 'pdfjs-dist/cmaps', to: 'pdfjs/cmaps/', dir: true },
  { from: 'pdfjs-dist/wasm', to: 'pdfjs/wasm/', dir: true },
  { from: 'pdfjs-dist/iccs', to: 'pdfjs/iccs/', dir: true },
  { from: 'pdfjs-dist/LICENSE', to: 'pdfjs/LICENSE' },
  // zxing-cpp reader (WebAssembly) for local QR/barcode detection. Loaded only from
  // this origin: the package's default CDN location is overridden in barcode.worker.ts.
  { from: 'zxing-wasm/dist/reader/zxing_reader.wasm', to: 'zxing/zxing_reader.wasm' },
  { from: 'zxing-wasm/LICENSE', to: 'zxing/LICENSE' },
];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** Expand SOURCES into a flat list of { from, to } file pairs (paths relative). */
function expand() {
  const out = [];
  for (const s of SOURCES) {
    const abs = join(nodeModules, s.from);
    if (!existsSync(abs)) {
      if (s.optional) continue;
      throw new Error(`Missing ${s.from}. Run "npm ci" first.`);
    }
    if (s.dir) {
      for (const f of walk(abs)) {
        out.push({ from: relative(nodeModules, f), to: join(s.to, relative(abs, f)) });
      }
    } else {
      out.push({ from: s.from, to: s.to });
    }
  }
  return out.sort((a, b) => a.to.localeCompare(b.to));
}

function loadManifest() {
  return JSON.parse(readFileSync(manifestPath, 'utf8'));
}

function packageVersion(name) {
  return JSON.parse(readFileSync(join(nodeModules, name, 'package.json'), 'utf8')).version;
}

const args = new Set(process.argv.slice(2));

if (args.has('--print-hashes')) {
  const files = Object.fromEntries(expand().map(({ from, to }) => [to, sha256(join(nodeModules, from))]));
  const versions = Object.fromEntries(
    ['tesseract.js', 'tesseract.js-core', '@tesseract.js-data/eng', 'pdfjs-dist', 'zxing-wasm'].map((n) => [n, packageVersion(n)]),
  );
  process.stdout.write(`${JSON.stringify({ versions, files }, null, 2)}\n`);
  process.exit(0);
}

const manifest = loadManifest();
let failures = 0;

if (args.has('--verify-only')) {
  for (const [to, expected] of Object.entries(manifest.files)) {
    const dest = join(vendorDir, to);
    if (!existsSync(dest)) {
      console.error(`MISSING public/vendor/${to}`);
      failures++;
    } else if (sha256(dest) !== expected) {
      console.error(`HASH MISMATCH public/vendor/${to}`);
      failures++;
    }
  }
  if (failures) {
    console.error(`Asset verification failed (${failures}). Run "npm run setup:assets".`);
    process.exit(1);
  }
  console.log(`Verified ${Object.keys(manifest.files).length} local runtime assets in public/vendor.`);
  process.exit(0);
}

// 1. Installed package versions must match the versions the hashes were pinned for.
for (const [name, version] of Object.entries(manifest.versions)) {
  const installed = packageVersion(name);
  if (installed !== version) {
    console.error(`Version mismatch for ${name}: installed ${installed}, manifest ${version}`);
    failures++;
  }
}

// 2. Every source file must match its pinned hash; no unexpected/missing files.
const pairs = expand();
const expectedKeys = new Set(Object.keys(manifest.files));
for (const { from, to } of pairs) {
  const expected = manifest.files[to];
  if (!expected) {
    console.error(`Unpinned asset ${to} (from ${from}); update scripts/asset-manifest.json deliberately.`);
    failures++;
    continue;
  }
  expectedKeys.delete(to);
  if (sha256(join(nodeModules, from)) !== expected) {
    console.error(`HASH MISMATCH in source ${from}`);
    failures++;
  }
}
for (const missing of expectedKeys) {
  console.error(`Pinned asset not found in node_modules: ${missing}`);
  failures++;
}
if (failures) {
  console.error(`Asset preparation aborted (${failures} problem(s)); nothing was copied.`);
  process.exit(1);
}

// 3. Copy and re-verify.
for (const { from, to } of pairs) {
  const dest = join(vendorDir, to);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(join(nodeModules, from), dest);
  if (sha256(dest) !== manifest.files[to]) {
    console.error(`HASH MISMATCH after copy: ${to}`);
    process.exit(1);
  }
}
console.log(`Prepared ${pairs.length} local runtime assets in public/vendor (SHA-256 verified).`);
