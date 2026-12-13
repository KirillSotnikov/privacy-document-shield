/**
 * Image metadata inspection (JPEG and PNG), pure and bounded. Reports which
 * kinds of embedded information are present — never their values (GPS is
 * reported as "present", not as coordinates). Parsing walks segment/chunk
 * headers only; nothing is decompressed or executed.
 *
 * Spec references: JPEG/JFIF markers (ITU-T T.81 Annex B), Exif 2.32 (APP1
 * "Exif\0\0" + TIFF IFDs), XMP (APP1 with the XMP namespace signature),
 * Photoshop IRB / IPTC-IIM (APP13 "Photoshop 3.0\0"), PNG (ISO/IEC 15948:
 * tEXt, zTXt, iTXt, eXIf, tIME chunks).
 */
import type { DocumentFinding } from '../detection/types';

const MAX_SEGMENTS = 512;

interface ExifSummary {
  gps: boolean;
  camera: boolean;
  datetime: boolean;
  owner: boolean;
  thumbnail: boolean;
  tags: number;
}

const ascii = (b: Uint8Array, start: number, len: number) => {
  let s = '';
  for (let i = start; i < Math.min(b.length, start + len); i++) s += String.fromCharCode(b[i]!);
  return s;
};

/** Walk TIFF IFD0 (+ Exif and GPS sub-IFD pointers) and note tag groups. Bounded and defensive. */
export function summarizeExif(b: Uint8Array, tiffStart: number, end: number): ExifSummary | null {
  const out: ExifSummary = { gps: false, camera: false, datetime: false, owner: false, thumbnail: false, tags: 0 };
  if (tiffStart + 8 > end) return null;
  const le = ascii(b, tiffStart, 2) === 'II';
  if (!le && ascii(b, tiffStart, 2) !== 'MM') return null;
  const u16 = (o: number) => (o + 2 > end ? -1 : le ? b[o]! | (b[o + 1]! << 8) : (b[o]! << 8) | b[o + 1]!);
  const u32 = (o: number) =>
    o + 4 > end ? -1 : le ? (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16)) + b[o + 3]! * 0x1000000 : b[o]! * 0x1000000 + ((b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!);
  const seen = new Set<number>();
  const walk = (ifdOffset: number, depth: number) => {
    const at = tiffStart + ifdOffset;
    if (depth > 3 || ifdOffset <= 0 || at + 2 > end || seen.has(at)) return;
    seen.add(at);
    const n = u16(at);
    if (n < 0 || n > 400) return;
    for (let i = 0; i < n; i++) {
      const e = at + 2 + i * 12;
      const tag = u16(e);
      if (tag < 0) return;
      out.tags++;
      if (tag === 0x8825) {
        out.gps = true;
        walk(u32(e + 8), depth + 1);
      } else if (tag === 0x8769) walk(u32(e + 8), depth + 1);
      else if (tag === 0x010f || tag === 0x0110 || tag === 0xa434 || tag === 0xa431 || tag === 0xa435) out.camera = true;
      else if (tag === 0x0132 || tag === 0x9003 || tag === 0x9004) out.datetime = true;
      else if (tag === 0x013b || tag === 0x8298 || tag === 0xa430 || tag === 0x9c9d) out.owner = true;
    }
    const next = u32(at + 2 + n * 12);
    if (depth === 0 && next > 0) {
      out.thumbnail = true;
      walk(next, depth + 1);
    }
  };
  walk(u32(tiffStart + 4), 0);
  return out;
}

function exifFindings(prefix: string, s: ExifSummary): DocumentFinding[] {
  const parts: string[] = [];
  if (s.camera) parts.push('camera make/model or serial number');
  if (s.datetime) parts.push('capture date and time');
  if (s.owner) parts.push('author or owner name');
  if (s.thumbnail) parts.push('embedded thumbnail');
  const out: DocumentFinding[] = [
    {
      id: `${prefix}-exif`,
      kind: 'image-exif',
      status: 'found',
      label: 'Camera (EXIF) metadata',
      detail: parts.length ? `Contains ${parts.join(', ')}.` : `${s.tags} EXIF fields.`,
      sensitive: s.owner || s.camera,
    },
  ];
  out.push(
    s.gps
      ? { id: `${prefix}-gps`, kind: 'image-gps', status: 'found', label: 'GPS location', detail: 'The image records where it was taken.', sensitive: true }
      : { id: `${prefix}-gps`, kind: 'image-gps', status: 'not-found', label: 'GPS location' },
  );
  return out;
}

export function inspectJpeg(b: Uint8Array): DocumentFinding[] {
  const f: DocumentFinding[] = [];
  let exif: ExifSummary | null = null;
  let xmp = false;
  let iptc = false;
  let comment = false;
  let pos = 2;
  let n = 0;
  if (b[0] !== 0xff || b[1] !== 0xd8) return [{ id: 'img-meta', kind: 'image-metadata', status: 'failed', label: 'Image metadata', detail: 'Not a JPEG stream.' }];
  while (pos + 4 <= b.length && n++ < MAX_SEGMENTS) {
    if (b[pos] !== 0xff) break;
    const marker = b[pos + 1]!;
    if (marker === 0xd9 || marker === 0xda) break; // EOI / start of scan: metadata segments come before
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2;
      continue;
    }
    const len = (b[pos + 2]! << 8) | b[pos + 3]!;
    if (len < 2) break;
    const start = pos + 4;
    const end = Math.min(b.length, pos + 2 + len);
    if (marker === 0xe1 && ascii(b, start, 6) === 'Exif\0\0') exif = summarizeExif(b, start + 6, end) ?? exif;
    // XMP packet signature: the XMP namespace identifier (http scheme + ns.adobe.com/xap/1.0/ + NUL). Compared as bytes, never fetched.
    else if (marker === 0xe1 && ascii(b, start, 5) === 'http:' && ascii(b, start + 7, 22) === 'ns.adobe.com/xap/1.0/\0') xmp = true;
    else if (marker === 0xed && ascii(b, start, 14) === 'Photoshop 3.0\0') iptc = true;
    else if (marker === 0xfe) comment = true;
    pos += 2 + len;
  }
  if (exif) f.push(...exifFindings('jpeg', exif));
  else f.push({ id: 'jpeg-exif', kind: 'image-exif', status: 'not-found', label: 'Camera (EXIF) metadata' }, { id: 'jpeg-gps', kind: 'image-gps', status: 'not-found', label: 'GPS location' });
  f.push(
    { id: 'jpeg-xmp', kind: 'image-xmp', status: xmp ? 'found' : 'not-found', label: 'XMP metadata', detail: xmp ? 'May include author, software, edit history or location.' : undefined, sensitive: xmp },
    { id: 'jpeg-iptc', kind: 'image-iptc', status: iptc ? 'found' : 'not-found', label: 'IPTC captions and credits', detail: iptc ? 'May include names, captions, keywords or location.' : undefined, sensitive: iptc },
    { id: 'jpeg-comment', kind: 'image-comment', status: comment ? 'found' : 'not-found', label: 'Embedded comment', detail: comment ? 'Free text stored in the file.' : undefined },
  );
  return f;
}

export function inspectPng(b: Uint8Array): DocumentFinding[] {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!sig.every((v, i) => b[i] === v)) return [{ id: 'img-meta', kind: 'image-metadata', status: 'failed', label: 'Image metadata', detail: 'Not a PNG stream.' }];
  const textKeys = new Set<string>();
  let exif: ExifSummary | null = null;
  let time = false;
  let pos = 8;
  let n = 0;
  while (pos + 12 <= b.length && n++ < MAX_SEGMENTS * 4) {
    const len = b[pos]! * 0x1000000 + ((b[pos + 1]! << 16) | (b[pos + 2]! << 8) | b[pos + 3]!);
    const type = ascii(b, pos + 4, 4);
    const start = pos + 8;
    const end = start + len;
    if (end + 4 > b.length) break;
    if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
      let k = start;
      while (k < Math.min(end, start + 80) && b[k] !== 0) k++;
      const key = ascii(b, start, k - start).replace(/[^\x20-\x7e]/g, '');
      if (key) textKeys.add(key);
    } else if (type === 'eXIf') exif = summarizeExif(b, start, end);
    else if (type === 'tIME') time = true;
    else if (type === 'IEND') break;
    pos = end + 4;
  }
  const f: DocumentFinding[] = [];
  if (exif) f.push(...exifFindings('png', exif));
  else f.push({ id: 'png-exif', kind: 'image-exif', status: 'not-found', label: 'Camera (EXIF) metadata' }, { id: 'png-gps', kind: 'image-gps', status: 'not-found', label: 'GPS location' });
  const keys = [...textKeys].slice(0, 8);
  f.push({
    id: 'png-text',
    kind: 'image-text-chunks',
    status: textKeys.size ? 'found' : 'not-found',
    label: 'Text fields',
    detail: textKeys.size ? `Field names: ${keys.join(', ')}${textKeys.size > keys.length ? ', …' : ''}.` : undefined,
    sensitive: [...textKeys].some((k) => /author|comment|description|copyright|source|title|xml:com\.adobe\.xmp/i.test(k)),
  });
  f.push({ id: 'png-time', kind: 'image-time', status: time ? 'found' : 'not-found', label: 'Last-modified time' });
  return f;
}

export function inspectImage(bytes: Uint8Array, kind: 'png' | 'jpeg'): DocumentFinding[] {
  try {
    return kind === 'png' ? inspectPng(bytes) : inspectJpeg(bytes);
  } catch {
    return [{ id: 'img-meta', kind: 'image-metadata', status: 'failed', label: 'Image metadata', detail: 'The metadata could not be read.' }];
  }
}
