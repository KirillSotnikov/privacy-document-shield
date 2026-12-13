import { describe, expect, it } from 'vitest';
import { findAscii, pdfLooksEncrypted, readJpegDimensions, readPngDimensions, sniffKind } from '../../src/modules/intake/signature';
import { makeHugeHeaderPng, makePdf, readFixture } from '../helpers/fixtures';

describe('sniffKind (magic bytes)', () => {
  it('identifies the real synthetic fixtures', () => {
    expect(sniffKind(readFixture('demo_contact.png'))).toBe('png');
    expect(sniffKind(readFixture('demo_contact_alt.jpg'))).toBe('jpeg');
    expect(sniffKind(readFixture('demo_two_pages.pdf'))).toBe('pdf');
  });
  it('returns null for text, empty and short input', () => {
    expect(sniffKind(new TextEncoder().encode('hello, this is plain text'))).toBeNull();
    expect(sniffKind(new Uint8Array())).toBeNull();
    expect(sniffKind(new Uint8Array([0x89, 0x50]))).toBeNull();
  });
});

describe('header dimensions', () => {
  it('reads PNG IHDR of the demo fixture (1530 x 1980)', () => {
    expect(readPngDimensions(readFixture('demo_contact.png'))).toEqual({ width: 1530, height: 1980 });
  });
  it('reads JPEG SOF of the alternate fixture (1530 x 1980)', () => {
    expect(readJpegDimensions(readFixture('demo_contact_alt.jpg'))).toEqual({ width: 1530, height: 1980 });
  });
  it('returns null for the truncated corrupt PNG fixture', () => {
    const bytes = readFixture('corrupt_image.png');
    expect(sniffKind(bytes)).toBe('png'); // signature present…
    expect(readPngDimensions(bytes)).toBeNull(); // …but no valid IHDR
  });
  it('returns null for a JPEG truncated before its frame header', () => {
    const jpg = readFixture('demo_contact_alt.jpg');
    expect(readJpegDimensions(jpg.subarray(0, 20))).toBeNull();
  });
  it('reads claimed dimensions without decoding pixel data', () => {
    expect(readPngDimensions(makeHugeHeaderPng(40000, 30000))).toEqual({ width: 40000, height: 30000 });
  });
});

describe('PDF helpers', () => {
  it('findAscii locates tokens and respects bounds', () => {
    const b = new TextEncoder().encode('xx%PDF-1.7');
    expect(findAscii(b, '%PDF-')).toBe(2);
    expect(findAscii(b, '%PDF-', 0, 4)).toBe(-1);
  });
  it('flags encrypted PDFs and not the plain fixtures', () => {
    expect(pdfLooksEncrypted(makePdf(1, { encrypt: true }))).toBe(true);
    expect(pdfLooksEncrypted(makePdf(1))).toBe(false);
    expect(pdfLooksEncrypted(readFixture('demo_two_pages.pdf'))).toBe(false);
  });
});
