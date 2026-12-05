/**
 * M7 Fresh PDF encoder. Writes a brand-new PDF from scratch: per page exactly
 * one lossless (FlateDecode) DeviceRGB image drawn over the full MediaBox.
 *
 * Nothing from the source document is copied: no text layer, fonts, metadata
 * (/Info, XMP), annotations, links, forms, scripts, attachments or object
 * streams. The output is image-only, so it is not searchable or accessible.
 */

export interface EncodedPage {
  widthPx: number;
  heightPx: number;
  widthPt: number;
  heightPt: number;
  /** zlib/Flate-compressed packed RGB pixels (widthPx × heightPx × 3 bytes before compression). */
  rgbDeflated: Uint8Array;
}

export const PDF_HEADER = '%PDF-1.7\n%âãÏÓ\n';

/** Point values: up to 4 decimals, no exponent notation. */
export function fmtNumber(n: number): string {
  if (!Number.isFinite(n) || n <= 0 || n > 14400) throw new RangeError('Invalid page size');
  return String(Number(n.toFixed(4)));
}

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

/** Object numbers: 1 catalog, 2 pages, then per page i: page 3+3i, content 4+3i, image 5+3i. */
export function buildImagePdf(pages: readonly EncodedPage[]): Uint8Array {
  if (pages.length === 0) throw new RangeError('No pages to export');
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (c: Uint8Array) => {
    chunks.push(c);
    length += c.length;
  };
  const object = (num: number, dict: string, stream?: Uint8Array) => {
    offsets[num] = length;
    push(ascii(`${num} 0 obj\n${dict}`));
    if (stream) {
      push(ascii('\nstream\n'));
      push(stream);
      push(ascii('\nendstream'));
    }
    push(ascii('\nendobj\n'));
  };

  push(ascii(PDF_HEADER));
  const pageNum = (i: number) => 3 + 3 * i;
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageNum(i)} 0 R`).join(' ')}] >>`);
  pages.forEach((p, i) => {
    if (!Number.isInteger(p.widthPx) || !Number.isInteger(p.heightPx) || p.widthPx < 1 || p.heightPx < 1) {
      throw new RangeError('Invalid raster size');
    }
    const w = fmtNumber(p.widthPt);
    const h = fmtNumber(p.heightPt);
    const n = pageNum(i);
    object(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    const content = ascii(`q\n${w} 0 0 ${h} 0 0 cm\n/Im0 Do\nQ\n`);
    object(n + 1, `<< /Length ${content.length} >>`, content);
    object(
      n + 2,
      `<< /Type /XObject /Subtype /Image /Width ${p.widthPx} /Height ${p.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${p.rgbDeflated.length} >>`,
      p.rgbDeflated,
    );
  });

  const size = 3 + 3 * pages.length;
  const xref = length;
  let table = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let i = 1; i < size; i++) table += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  push(ascii(`${table}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));

  const out = new Uint8Array(length);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
