/**
 * Hidden-content inspection (image metadata), native-text corroboration,
 * Find & Redact search and barcode payload classification. Synthetic bytes only.
 */
import { describe, expect, it } from 'vitest';
import { inspectJpeg, inspectPng } from '../../src/modules/inspection/imageMetadata';
import { countRevisions } from '../../src/modules/inspection/pdfInspect';
import { similarity, splitNativeText } from '../../src/modules/detection/text/nativeText';
import { searchPages } from '../../src/modules/detection/search';
import { buildTextPage, createEngine } from '../../src/modules/detection';
import { analyzeOcrPage } from '../../src/modules/detection/pagePipeline';
import { classifyBarcodeText } from '../../src/modules/visual/barcodeContent';
import { symbolsToCandidates } from '../../src/modules/visual/barcodeScanner';
import { textPageOf } from '../helpers/textLayout';

const enc = (s: string) => [...s].map((c) => c.charCodeAt(0));
const u16be = (n: number) => [(n >> 8) & 255, n & 255];
const u32be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

/** Minimal big-endian TIFF with IFD0 entries: Make (0x010f) and GPS IFD pointer (0x8825). */
function tiff(withGps: boolean): number[] {
  const entries: number[][] = [[...u16be(0x010f), ...u16be(2), ...u32be(4), ...enc('Zq9\0')]];
  if (withGps) entries.push([...u16be(0x8825), ...u16be(4), ...u32be(1), ...u32be(0)]);
  const ifd = [...u16be(entries.length), ...entries.flat(), ...u32be(0)];
  return [...enc('MM'), ...u16be(42), ...u32be(8), ...ifd];
}

function jpeg(segments: number[][]): Uint8Array {
  return new Uint8Array([0xff, 0xd8, ...segments.flat(), 0xff, 0xda, 0, 2, 0xff, 0xd9]);
}
const seg = (marker: number, payload: number[]) => [0xff, marker, ...u16be(payload.length + 2), ...payload];

function png(chunks: [string, number[]][]): Uint8Array {
  const out = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (const [type, data] of [...chunks, ['IEND', []] as [string, number[]]]) out.push(...u32be(data.length), ...enc(type), ...data, 0, 0, 0, 0);
  return new Uint8Array(out);
}

describe('image metadata', () => {
  it('JPEG: EXIF with GPS, XMP, IPTC and comment are reported as present (no values)', () => {
    const xmpSig = [...enc('http:'), ...enc('//'), ...enc('ns.adobe.com/xap/1.0/'), 0, ...enc('<x/>')];
    const f = inspectJpeg(jpeg([seg(0xe1, [...enc('Exif\0\0'), ...tiff(true)]), seg(0xe1, xmpSig), seg(0xed, [...enc('Photoshop 3.0\0'), 1, 2]), seg(0xfe, enc('note'))]));
    const st = Object.fromEntries(f.map((x) => [x.kind, x.status]));
    expect(st).toMatchObject({ 'image-exif': 'found', 'image-gps': 'found', 'image-xmp': 'found', 'image-iptc': 'found', 'image-comment': 'found' });
    expect(JSON.stringify(f)).not.toContain('Zq9');
  });

  it('JPEG without metadata reports "not found"; truncated input does not throw', () => {
    const f = inspectJpeg(jpeg([]));
    expect(f.every((x) => x.status === 'not-found')).toBe(true);
    expect(() => inspectJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff]))).not.toThrow();
    expect(inspectJpeg(new Uint8Array([1, 2, 3]))[0]!.status).toBe('failed');
  });

  it('PNG: text chunk keys (not values) and eXIf without GPS', () => {
    const f = inspectPng(png([['tEXt', [...enc('Author'), 0, ...enc('Synthetic Person')]], ['eXIf', tiff(false)], ['tIME', [7, 234, 1, 1, 0, 0, 0]]]));
    const text = f.find((x) => x.kind === 'image-text-chunks')!;
    expect(text.status).toBe('found');
    expect(text.detail).toContain('Author');
    expect(JSON.stringify(f)).not.toContain('Synthetic Person');
    expect(f.find((x) => x.kind === 'image-gps')!.status).toBe('not-found');
    expect(f.find((x) => x.kind === 'image-time')!.status).toBe('found');
  });

  it('counts PDF revisions by %%EOF markers', () => {
    expect(countRevisions(new Uint8Array(enc('%PDF-1.7 ... %%EOF\n'))) ).toBe(1);
    expect(countRevisions(new Uint8Array(enc('%PDF %%EOF\n update %%EOF\n')))).toBe(2);
  });
});

describe('native text corroboration', () => {
  const ocr = textPageOf(['Email: alex@example.com']);
  const word = (str: string, x0: number, y0: number) => ({ str, bbox: { x0, y0, x1: x0 + str.length * 18, y1: y0 + 40 }, upright: true });

  it('keeps native words that OCR sees and flags the rest as hidden', () => {
    const items = [word('Email:', 100, 100), word('alex@example.com', 220, 100), word('SSN 123-45-6789', 100, 900)];
    const split = splitNativeText(items, ocr);
    expect(split.visible.words.map((w) => w.text)).toEqual(['Email:', 'alex@example.com']);
    expect(split.hidden.words.map((w) => w.text)).toEqual(['SSN', '123-45-6789']);
  });

  it('hidden text becomes a finding (with entity kinds) and never a mask', () => {
    const items = [word('Email:', 100, 100), word('alex@example.com', 220, 100), word('SSN 123-45-6789', 100, 900)];
    const a = analyzeOcrPage(createEngine(), ocr, { native: items });
    expect(a.analyzed.map((c) => c.entityType)).toEqual(['EMAIL_ADDRESS']);
    const hidden = a.findings.find((f) => f.kind === 'hidden-text')!;
    expect(hidden.detail).toContain('Social Security number');
    expect(hidden.detail).not.toContain('123-45-6789');
  });

  it('rotated items are not used and are reported', () => {
    const a = analyzeOcrPage(createEngine(), ocr, { native: [{ ...word('rotated', 100, 300), upright: false }] });
    expect(a.findings.some((f) => f.kind === 'rotated-text')).toBe(true);
  });

  it('similarity is symmetric and bounded', () => {
    expect(similarity('example', 'example')).toBe(1);
    expect(similarity('example', 'exarnple')).toBeGreaterThan(0.5);
    expect(similarity('abc', 'xyz')).toBe(0);
  });
});

describe('Find & Redact', () => {
  const pages = [buildTextPage(textPageOf(['Prepared for Jamie Sample', 'Jamie Sample signed on behalf of SampleCorp'])), buildTextPage(textPageOf(['Contact JAMIE SAMPLE'], { pageIndex: 1 }))];

  it('case-insensitive, multi-word, across pages', () => {
    const r = searchPages(pages, '  jamie   sample ', { wholeWord: false });
    expect(r.map((c) => [c.pageIndex, c.text])).toEqual([
      [0, 'Jamie Sample'],
      [0, 'Jamie Sample'],
      [1, 'JAMIE SAMPLE'],
    ]);
    expect(r.every((c) => c.entityType === 'CUSTOM_TEXT' && c.defaultSelected)).toBe(true);
  });

  it('whole-word option', () => {
    expect(searchPages(pages, 'sample', { wholeWord: false })).toHaveLength(4);
    expect(searchPages(pages, 'sample', { wholeWord: true })).toHaveLength(3);
  });

  it('partial-token matches get proportional, approximate geometry', () => {
    const [m] = searchPages(pages, 'corp', { wholeWord: false });
    expect(m!.geometry).toBe('approximate');
    expect(m!.region.w).toBeLessThan(0.05);
  });

  it('ignores 1-character queries', () => {
    expect(searchPages(pages, 'a', { wholeWord: false })).toEqual([]);
  });
});

describe('barcodes', () => {
  it('classifies payloads without exposing them', () => {
    expect(classifyBarcodeText('WIFI:S:Example;T:WPA;P:not-a-real-pass;;')).toMatchObject({ kind: 'Wi-Fi network credentials', secret: true });
    expect(classifyBarcodeText('otpauth://totp/Example:user?secret=JBSWY3DPEHPK3PXP')).toMatchObject({ secret: true });
    expect(classifyBarcodeText('BEGIN:VCARD\nFN:Synthetic\nEND:VCARD').personal).toBe(true);
    expect(classifyBarcodeText('https://example.com/x').kind).toBe('web address');
    expect(classifyBarcodeText('0123456789012').kind).toBe('number');
  });

  it('maps symbols to padded visual candidates; linear codes get an estimated height', () => {
    const qr = symbolsToCandidates([{ format: 'QRCode', points: [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 200 }, { x: 100, y: 200 }], kind: 'web address', secret: false, personal: false }], 0, 1000, 1000);
    expect(qr[0]!.entityType).toBe('QR_CODE');
    expect(qr[0]!.pixelBox.x0).toBeLessThan(100);
    expect(qr[0]!.text).not.toContain('example');
    const bar = symbolsToCandidates([{ format: 'Code128', points: [{ x: 100, y: 500 }, { x: 400, y: 500 }, { x: 400, y: 502 }, { x: 100, y: 502 }], kind: 'number', secret: false, personal: false }], 0, 1000, 1000);
    expect(bar[0]!.entityType).toBe('BARCODE');
    expect(bar[0]!.pixelBox.y1 - bar[0]!.pixelBox.y0).toBeGreaterThan(80);
    expect(bar[0]!.geometry).toBe('approximate');
  });
});
