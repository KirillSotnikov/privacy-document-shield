import { describe, expect, it } from 'vitest';
import { checkDescriptor, inspectFile, type FileDescriptor } from '../../src/modules/intake/intake';
import { DEFAULT_LIMITS } from '../../src/modules/intake/limits';
import { SafeError, toSafeError } from '../../src/modules/intake/errors';
import { makeHugeHeaderPng, makePdf, readFixture } from '../helpers/fixtures';

const L = DEFAULT_LIMITS;
const desc = (name: string, type: string, bytes: Uint8Array): FileDescriptor => ({ name, type, size: bytes.length });

function rejectCode(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(SafeError);
    return (e as SafeError).code;
  }
  throw new Error('expected rejection');
}

describe('inspectFile accepts valid synthetic fixtures', () => {
  it('PNG with declared MIME', () => {
    const b = readFixture('demo_contact.png');
    expect(inspectFile(desc('demo_contact.png', 'image/png', b), b, L)).toEqual({
      kind: 'png',
      headerDimensions: { width: 1530, height: 1980 },
    });
  });
  it('JPEG with empty declared MIME (allowed when signature matches)', () => {
    const b = readFixture('demo_contact_alt.jpg');
    expect(inspectFile(desc('x.JPG', '', b), b, L).kind).toBe('jpeg');
  });
  it('PDF', () => {
    const b = readFixture('demo_two_pages.pdf');
    expect(inspectFile(desc('d.pdf', 'application/pdf', b), b, L)).toEqual({ kind: 'pdf', headerDimensions: null });
  });
});

describe('inspectFile rejects unsafe or invalid input', () => {
  const png = readFixture('demo_contact.png');
  it('empty file', () => {
    expect(rejectCode(() => checkDescriptor({ name: 'a.png', type: 'image/png', size: 0 }, L))).toBe('empty-file');
  });
  it('file over the 20 MiB limit (checked before reading bytes)', () => {
    expect(rejectCode(() => checkDescriptor({ name: 'a.png', type: 'image/png', size: 20 * 1024 * 1024 + 1 }, L))).toBe(
      'file-too-large',
    );
    expect(() => checkDescriptor({ name: 'a.png', type: 'image/png', size: 20 * 1024 * 1024 }, L)).not.toThrow();
  });
  it('unsupported extensions', () => {
    for (const name of ['a.gif', 'a.txt', 'a.svg', 'noext', 'a.png.exe']) {
      expect(rejectCode(() => checkDescriptor({ name, type: '', size: 10 }, L))).toBe('unsupported-type');
    }
  });
  it('PNG bytes named .jpg (signature/extension mismatch)', () => {
    expect(rejectCode(() => inspectFile(desc('a.jpg', 'image/jpeg', png), png, L))).toBe('type-mismatch');
  });
  it('declared MIME disagrees with extension', () => {
    expect(rejectCode(() => inspectFile(desc('a.png', 'image/jpeg', png), png, L))).toBe('type-mismatch');
    expect(rejectCode(() => inspectFile(desc('a.png', 'application/octet-stream', png), png, L))).toBe('type-mismatch');
  });
  it('text content named .png', () => {
    const txt = new TextEncoder().encode('This is not an image. '.repeat(10));
    expect(rejectCode(() => inspectFile(desc('a.png', 'image/png', txt), txt, L))).toBe('type-mismatch');
  });
  it('truncated corrupt PNG fixture', () => {
    const b = readFixture('corrupt_image.png');
    expect(rejectCode(() => inspectFile(desc('corrupt_image.png', 'image/png', b), b, L))).toBe('corrupt-file');
  });
  it('dimensions over the limits before decoding', () => {
    const big = makeHugeHeaderPng(20000, 20000);
    expect(rejectCode(() => inspectFile(desc('a.png', 'image/png', big), big, L))).toBe('dimensions-too-large');
    const mp = makeHugeHeaderPng(4000, 3001); // 12.004 MP > 12 MP
    expect(rejectCode(() => inspectFile(desc('a.png', 'image/png', mp), mp, L))).toBe('dimensions-too-large');
    const ok = makeHugeHeaderPng(4000, 3000); // exactly 12 MP
    expect(inspectFile(desc('a.png', 'image/png', ok), ok, L).kind).toBe('png');
  });
  it('zero dimensions', () => {
    const z = makeHugeHeaderPng(0, 100);
    expect(rejectCode(() => inspectFile(desc('a.png', 'image/png', z), z, L))).toBe('dimensions-invalid');
  });
  it('encrypted PDF', () => {
    const e = makePdf(1, { encrypt: true });
    expect(rejectCode(() => inspectFile(desc('a.pdf', 'application/pdf', e), e, L))).toBe('pdf-encrypted');
  });
  it('size mismatch between descriptor and bytes', () => {
    expect(rejectCode(() => inspectFile({ name: 'a.png', type: 'image/png', size: png.length + 1 }, png, L))).toBe('read-failed');
  });
});

describe('safe error messages', () => {
  it('never include the file name or raw exception text', () => {
    const name = 'secret-name-12345.png';
    const b = readFixture('corrupt_image.png');
    try {
      inspectFile(desc(name, 'image/png', b), b, L);
    } catch (e) {
      expect((e as Error).message).not.toContain('secret-name');
    }
    const wrapped = toSafeError(new Error('raw internal detail alex@example.com'), 'ocr-failed');
    expect(wrapped.message).not.toContain('alex@example.com');
    expect(wrapped.code).toBe('ocr-failed');
  });
  it('fills limit parameters', () => {
    expect(new SafeError('file-too-large', { maxMiB: 20 }).message).toContain('20 MiB');
  });
});
