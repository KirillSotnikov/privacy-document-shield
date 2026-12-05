/**
 * Test-only helpers: synthetic fixture access (with hash verification against
 * the fixture manifest) and generators for synthetic negative inputs.
 * Runtime code never imports this file or reads the manifest.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FIXTURE_DIR = join(ROOT, 'fixtures', 'synthetic', 'week4');

export interface ManifestRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface ManifestField {
  category: 'email' | 'phone' | 'date';
  value: string;
  expected_region_normalized: ManifestRegion;
}
export interface ManifestFixture {
  file: string;
  sha256: string;
  pages: { index: number; fields: ManifestField[] }[];
  recoverable_hidden_values?: string[];
}

export const manifest: { fixtures: ManifestFixture[] } = JSON.parse(
  readFileSync(join(FIXTURE_DIR, 'manifest.json'), 'utf8'),
);

export function fixture(name: string): ManifestFixture {
  const f = manifest.fixtures.find((x) => x.file === name);
  if (!f) throw new Error(`Fixture ${name} not in manifest`);
  return f;
}

export function fixturePath(name: string): string {
  return join(FIXTURE_DIR, name);
}

export const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** Read a fixture and fail loudly if it does not match the manifest hash. */
export function readFixture(name: string): Buffer {
  const bytes = readFileSync(fixturePath(name));
  const expected = fixture(name).sha256;
  if (sha256(bytes) !== expected) throw new Error(`Fixture ${name} hash mismatch`);
  return bytes;
}

/** Every synthetic value in the manifest (used to check that logs never contain them). */
export function allSyntheticValues(): string[] {
  return manifest.fixtures.flatMap((f) => [
    ...f.pages.flatMap((p) => p.fields.map((x) => x.value)),
    ...(f.recoverable_hidden_values ?? []),
  ]);
}

// ---------- region comparison ----------
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function intersectionArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

export function centerInside(inner: Rect, outer: Rect): boolean {
  const cx = inner.x + inner.w / 2;
  const cy = inner.y + inner.h / 2;
  return cx >= outer.x && cx <= outer.x + outer.w && cy >= outer.y && cy <= outer.y + outer.h;
}

/**
 * Location acceptance used by OCR tests (fixed before running them):
 *  1. the candidate's centre lies inside the expected field region;
 *  2. at least half of the candidate's area lies inside the expected region;
 *  3. it does not overlap any OTHER field's expected region (no spill).
 */
export function locationVerdict(candidate: Rect, expected: Rect, others: Rect[]) {
  const inside = intersectionArea(candidate, expected) / (candidate.w * candidate.h);
  const spill = others.some((o) => intersectionArea(candidate, o) > 0);
  return { center: centerInside(candidate, expected), insideFraction: inside, spill };
}

// ---------- synthetic negative inputs ----------
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function ihdr(width: number, height: number, colorType = 0): Buffer {
  const d = Buffer.alloc(13);
  d.writeUInt32BE(width, 0);
  d.writeUInt32BE(height, 4);
  d[8] = 8;
  d[9] = colorType;
  return chunk('IHDR', d);
}

/** Valid solid white greyscale PNG. */
export function makeSolidPng(width: number, height: number): Buffer {
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width, 255)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([PNG_SIG, ihdr(width, height), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** PNG whose header claims huge dimensions (no pixel data): must be rejected before decode. */
export function makeHugeHeaderPng(width: number, height: number): Buffer {
  return Buffer.concat([PNG_SIG, ihdr(width, height), chunk('IEND', Buffer.alloc(0))]);
}

/** Minimal valid multi-page PDF with one line of synthetic text per page. */
export function makePdf(pageCount: number, opts: { encrypt?: boolean } = {}): Buffer {
  const objs: string[] = [];
  const pageIds = Array.from({ length: pageCount }, (_, i) => 4 + i * 2);
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Count ${pageCount} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  pageIds.forEach((id, i) => {
    const stream = `BT /F1 24 Tf 72 700 Td (Synthetic page ${i + 1}) Tj ET`;
    objs[id] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${id + 1} 0 R >>`;
    objs[id + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  let encryptId: number | null = null;
  if (opts.encrypt) {
    encryptId = objs.length;
    const hex32 = 'AB'.repeat(32);
    objs[encryptId] = `<< /Filter /Standard /V 1 /R 2 /O <${hex32}> /U <${'CD'.repeat(32)}> /P -4 >>`;
  }
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let i = 1; i < objs.length; i++) {
    offsets[i] = out.length;
    out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objs.length; i++) out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  const id = '0123456789ABCDEF0123456789ABCDEF';
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R${
    encryptId ? ` /Encrypt ${encryptId} 0 R /ID [<${id}> <${id}>]` : ''
  } >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
