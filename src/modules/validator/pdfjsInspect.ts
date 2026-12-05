/**
 * M8 Output validator: independent re-open of the exported bytes with PDF.js
 * (a different parser from validator/structure.ts). Generic over the small part
 * of the PDF.js API it uses, so Node tests can pass the legacy PDF.js build.
 */
import type { ExpectedPage, ValidationCheck } from './structure';

export interface PdfPageLike {
  view: number[];
  getTextContent(): Promise<{ items: unknown[] }>;
  getAnnotations(): Promise<unknown[]>;
}

export interface PdfDocLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
  getMetadata(): Promise<{ info: object; metadata: unknown }>;
  getAttachments(): Promise<unknown>;
  getJSActions(): Promise<unknown>;
}

/** Document-information keys that carry user/author data. */
const INFO_KEYS = ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate', 'Custom'];

export async function inspectWithPdfJs(doc: PdfDocLike, expected: readonly ExpectedPage[]): Promise<ValidationCheck> {
  const problems: string[] = [];
  if (doc.numPages !== expected.length) problems.push(`page count ${doc.numPages} ≠ ${expected.length}`);
  let textItems = 0;
  let annotations = 0;
  for (let i = 0; i < Math.min(doc.numPages, expected.length); i++) {
    const page = await doc.getPage(i + 1);
    textItems += (await page.getTextContent()).items.length;
    annotations += (await page.getAnnotations()).length;
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = page.view;
    if (Math.abs(x1 - x0 - expected[i]!.widthPt) > 0.01 || Math.abs(y1 - y0 - expected[i]!.heightPt) > 0.01) {
      problems.push(`page ${i + 1} size differs`);
    }
  }
  if (textItems > 0) problems.push(`${textItems} extractable text item(s)`);
  if (annotations > 0) problems.push(`${annotations} annotation(s)`);
  const attachments = await doc.getAttachments();
  if (attachments && (!(attachments instanceof Map) || attachments.size > 0)) problems.push('attachments present');
  if (await doc.getJSActions()) problems.push('document scripts present');
  const { info, metadata } = await doc.getMetadata();
  const infoRecord = info as Record<string, unknown>;
  const filled = INFO_KEYS.filter((k) => infoRecord[k] !== undefined && infoRecord[k] !== '');
  if (filled.length > 0) problems.push(`document info fields: ${filled.join(', ')}`);
  if (metadata) problems.push('XMP metadata present');
  return {
    id: 'pdfjs-reopen',
    label: 'Re-opened with PDF.js: no extractable text, annotations, attachments, scripts or metadata',
    passed: problems.length === 0,
    detail: problems.length === 0 ? `${doc.numPages} page(s), 0 text items, 0 annotations` : problems.join('; '),
  };
}
