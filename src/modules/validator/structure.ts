/**
 * M8 Output validator: byte-level checks on an exported PDF.
 *
 * Works only from the output bytes plus the expectations (page sizes and the
 * approved mask rects). It never sees the encoder's in-memory pixels.
 *
 *  1. Structure (allowlist): the file must parse as exactly the expected
 *     sequence of objects — catalog, page tree, and per page one page dict,
 *     one content stream that only draws the image, and one Flate RGB image.
 *     Any other key, object, string, filter, trailing data or incremental
 *     update fails. The xref offsets must point at the objects.
 *  2. Pixels: each page image is decompressed from the bytes and every pixel
 *     inside every approved mask rect must be exactly black.
 */
import type { PixelBox } from '../../types/contracts';

export interface ValidationCheck {
  id: string;
  label: string;
  passed: boolean;
  /** Counts and structural facts only — never document text. */
  detail: string;
}

export interface ExpectedPage {
  widthPx: number;
  heightPx: number;
  widthPt: number;
  heightPt: number;
  maskRects: PixelBox[];
}

export type Inflate = (data: Uint8Array) => Promise<Uint8Array>;

interface ParsedObject {
  num: number;
  offset: number;
  dict: string;
  stream: Uint8Array | null;
}

class StructureError extends Error {}

/** Byte-exact latin1 view (TextDecoder('latin1') is windows-1252 in browsers). */
export function bytesToLatin1(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
}

const NUM = String.raw`(\d+(?:\.\d+)?)`;
const HEADER = '%PDF-1.7\n%âãÏÓ\n';

function readDict(s: string, start: number): number {
  if (!s.startsWith('<<', start)) throw new StructureError('expected dictionary');
  let depth = 0;
  for (let i = start; i < s.length - 1; i++) {
    const two = s.slice(i, i + 2);
    if (two === '<<') {
      depth++;
      i++;
    } else if (two === '>>') {
      depth--;
      i++;
      if (depth === 0) return i + 1;
    } else if ('()\\%'.includes(s[i]!)) {
      // No strings or comments are allowed inside our dictionaries.
      throw new StructureError('unexpected string or comment in dictionary');
    }
  }
  throw new StructureError('unterminated dictionary');
}

function parse(bytes: Uint8Array): { objects: ParsedObject[]; size: number } {
  const s = bytesToLatin1(bytes);
  if (!s.startsWith(HEADER)) throw new StructureError('bad header');
  let pos = HEADER.length;
  const objects: ParsedObject[] = [];
  const objRe = /(\d+) 0 obj\n/y;
  for (;;) {
    objRe.lastIndex = pos;
    const m = objRe.exec(s);
    if (!m) break;
    const offset = pos;
    const num = Number(m[1]);
    if (num !== objects.length + 1) throw new StructureError('objects out of order');
    pos += m[0].length;
    const end = readDict(s, pos);
    const dict = s.slice(pos, end);
    pos = end;
    let stream: Uint8Array | null = null;
    if (s.startsWith('\nstream\n', pos)) {
      const len = /\/Length (\d+) >>$/.exec(dict);
      if (!len) throw new StructureError('stream without /Length');
      pos += 8;
      const n = Number(len[1]);
      if (pos + n > bytes.length) throw new StructureError('stream overruns file');
      stream = bytes.subarray(pos, pos + n);
      pos += n;
      if (!s.startsWith('\nendstream', pos)) throw new StructureError('bad stream end');
      pos += 10;
    }
    if (!s.startsWith('\nendobj\n', pos)) throw new StructureError('bad object end');
    pos += 8;
    objects.push({ num, offset, dict, stream });
  }
  const size = objects.length + 1;
  const xrefOffset = pos;
  let expectedTail = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (const o of objects) expectedTail += `${String(o.offset).padStart(10, '0')} 00000 n \n`;
  expectedTail += `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  // Exact match: correct xref offsets, minimal trailer (no /Info, /Encrypt, /Prev), nothing after %%EOF.
  if (s.slice(pos) !== expectedTail) throw new StructureError('xref/trailer mismatch or trailing data');
  return { objects, size };
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.001;

export async function validateStructureAndPixels(
  bytes: Uint8Array,
  expected: readonly ExpectedPage[],
  inflate: Inflate,
): Promise<ValidationCheck[]> {
  const structure: ValidationCheck = {
    id: 'structure',
    label: 'Fresh file structure: only page images (no text, fonts, links, scripts, forms, attachments or metadata)',
    passed: false,
    detail: '',
  };
  const pixels: ValidationCheck = {
    id: 'mask-pixels',
    label: 'Every approved mask region is solid black in the embedded page images',
    passed: false,
    detail: 'not checked (structure check failed)',
  };
  let images: { stream: Uint8Array; page: ExpectedPage }[];
  try {
    const { objects } = parse(bytes);
    const n = expected.length;
    if (objects.length !== 2 + 3 * n) throw new StructureError(`expected ${2 + 3 * n} objects, found ${objects.length}`);
    const get = (num: number) => objects[num - 1]!;
    if (get(1).dict !== '<< /Type /Catalog /Pages 2 0 R >>' || get(1).stream) throw new StructureError('catalog');
    const kids = expected.map((_, i) => `${3 + 3 * i} 0 R`).join(' ');
    if (get(2).dict !== `<< /Type /Pages /Count ${n} /Kids [${kids}] >>` || get(2).stream) throw new StructureError('page tree');
    images = expected.map((page, i) => {
      const pn = 3 + 3 * i;
      const pg = get(pn);
      const pm = new RegExp(
        `^<< /Type /Page /Parent 2 0 R /MediaBox \\[0 0 ${NUM} ${NUM}\\] /Resources << /XObject << /Im0 ${pn + 2} 0 R >> >> /Contents ${pn + 1} 0 R >>$`,
      ).exec(pg.dict);
      if (!pm || pg.stream) throw new StructureError(`page ${i + 1} dictionary`);
      const [w, h] = [Number(pm[1]), Number(pm[2])];
      if (!near(w, page.widthPt) || !near(h, page.heightPt)) throw new StructureError(`page ${i + 1} size`);
      const content = get(pn + 1);
      if (!content.stream || content.dict !== `<< /Length ${content.stream.length} >>`) throw new StructureError(`page ${i + 1} content`);
      const cm = new RegExp(`^q\\n${NUM} 0 0 ${NUM} 0 0 cm\\n/Im0 Do\\nQ\\n$`).exec(bytesToLatin1(content.stream));
      if (!cm || !near(Number(cm[1]), w) || !near(Number(cm[2]), h)) throw new StructureError(`page ${i + 1} content operators`);
      const img = get(pn + 2);
      const want = `<< /Type /XObject /Subtype /Image /Width ${page.widthPx} /Height ${page.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${img.stream?.length ?? -1} >>`;
      if (!img.stream || img.dict !== want) throw new StructureError(`page ${i + 1} image`);
      return { stream: img.stream, page };
    });
    structure.passed = true;
    structure.detail = `${n} page(s), ${objects.length} objects, each page = 1 image + 1 drawing command`;
  } catch (err) {
    structure.detail = err instanceof StructureError ? `rejected: ${err.message}` : 'rejected: unreadable file';
    return [structure, pixels];
  }

  try {
    let checked = 0;
    let bad = 0;
    for (const { stream, page } of images) {
      const rgb = await inflate(stream);
      if (rgb.length !== page.widthPx * page.heightPx * 3) throw new StructureError('image data size mismatch');
      for (const r of page.maskRects) {
        for (let y = r.y0; y < r.y1; y++) {
          for (let x = r.x0; x < r.x1; x++) {
            const i = (y * page.widthPx + x) * 3;
            checked++;
            if (rgb[i] !== 0 || rgb[i + 1] !== 0 || rgb[i + 2] !== 0) bad++;
          }
        }
      }
    }
    const rects = expected.reduce((s, p) => s + p.maskRects.length, 0);
    pixels.passed = bad === 0 && rects > 0;
    pixels.detail = rects === 0 ? 'no mask regions to check' : `${rects} region(s), ${checked} pixels checked, ${bad} not black`;
  } catch (err) {
    pixels.detail = err instanceof StructureError ? `rejected: ${err.message}` : 'rejected: image data could not be decompressed';
  }
  return [structure, pixels];
}
