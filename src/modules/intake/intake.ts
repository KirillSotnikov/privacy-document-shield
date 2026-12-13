/**
 * M1 File intake: decides whether a selected file may be decoded at all.
 *
 * Order of checks (cheapest first, nothing decoded until all pass):
 *   1. size (empty / over limit)
 *   2. extension and declared MIME type map to one supported kind
 *   3. magic bytes match that kind
 *   4. image header dimensions are valid and within limits
 * The renderer then performs the real decode and re-checks the decoded size.
 */
import type { DocumentKind } from '../../types/contracts';
import { SafeError } from './errors';
import type { ResourceLimits } from './limits';
import { pdfLooksEncrypted, readJpegDimensions, readPngDimensions, sniffKind, type Dimensions } from './signature';

const EXTENSION_KIND: Record<string, DocumentKind> = {
  png: 'png',
  jpg: 'jpeg',
  jpeg: 'jpeg',
  pdf: 'pdf',
};

const MIME_KIND: Record<string, DocumentKind> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'application/pdf': 'pdf',
};

export interface FileDescriptor {
  name: string;
  /** Declared MIME type from the browser; may be empty. */
  type: string;
  size: number;
}

export interface IntakeResult {
  kind: DocumentKind;
  /** Header dimensions for images (null for PDF, checked per page at render time). */
  headerDimensions: Dimensions | null;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** Step 1–2: metadata-only checks, before reading bytes. */
export function checkDescriptor(file: FileDescriptor, limits: ResourceLimits): DocumentKind {
  if (file.size === 0) throw new SafeError('empty-file');
  if (file.size > limits.maxFileBytes) {
    throw new SafeError('file-too-large', { maxMiB: Math.round(limits.maxFileBytes / 1024 / 1024) });
  }
  const extKind = EXTENSION_KIND[extensionOf(file.name)];
  if (!extKind) throw new SafeError('unsupported-type');
  const declared = file.type.trim().toLowerCase();
  if (declared !== '') {
    const mimeKind = MIME_KIND[declared];
    if (!mimeKind) throw new SafeError('type-mismatch');
    if (mimeKind !== extKind) throw new SafeError('type-mismatch');
  }
  return extKind;
}

export function checkImageDimensions(dims: Dimensions, limits: ResourceLimits): void {
  const { width, height } = dims;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new SafeError('dimensions-invalid');
  }
  if (
    width > limits.maxPageDimension ||
    height > limits.maxPageDimension ||
    width * height > limits.maxPagePixels
  ) {
    throw new SafeError('dimensions-too-large', {
      limit: `max ${limits.maxPageDimension}px per side and ${(limits.maxPagePixels / 1e6).toFixed(0)} MP`,
    });
  }
}

/** Steps 1–4 on the full file bytes. Throws SafeError on rejection. */
export function inspectFile(file: FileDescriptor, bytes: Uint8Array, limits: ResourceLimits): IntakeResult {
  const expected = checkDescriptor(file, limits);
  if (bytes.length !== file.size) throw new SafeError('read-failed');
  const actual = sniffKind(bytes);
  if (actual === null) {
    // A file with the right extension but no valid signature is treated as corrupt
    // when it is empty-ish/truncated, otherwise as a mismatch.
    throw new SafeError(bytes.length < 64 ? 'corrupt-file' : 'type-mismatch');
  }
  if (actual !== expected) throw new SafeError('type-mismatch');

  if (actual === 'pdf') {
    if (pdfLooksEncrypted(bytes)) throw new SafeError('pdf-encrypted');
    return { kind: 'pdf', headerDimensions: null };
  }
  const dims = actual === 'png' ? readPngDimensions(bytes) : readJpegDimensions(bytes);
  if (!dims) throw new SafeError('corrupt-file');
  checkImageDimensions(dims, limits);
  return { kind: actual, headerDimensions: dims };
}
