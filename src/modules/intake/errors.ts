/**
 * Safe, actionable intake/processing errors. Messages never contain file names,
 * document text, byte contents or raw exception strings.
 */
export type SafeErrorCode =
  | 'empty-file'
  | 'file-too-large'
  | 'unsupported-type'
  | 'type-mismatch'
  | 'corrupt-file'
  | 'dimensions-invalid'
  | 'dimensions-too-large'
  | 'pdf-encrypted'
  | 'pdf-too-many-pages'
  | 'pdf-no-pages'
  | 'raster-budget-exceeded'
  | 'read-failed'
  | 'ocr-failed'
  | 'ocr-timeout'
  | 'render-failed';

const MESSAGES: Record<SafeErrorCode, string> = {
  'empty-file': 'The selected file is empty. Choose a PNG, JPEG or PDF document.',
  'file-too-large': 'The file is larger than the {maxMiB} MiB limit. Choose a smaller file.',
  'unsupported-type': 'Unsupported file type. Choose a PNG, JPEG or PDF document.',
  'type-mismatch':
    "The file's extension or declared type does not match its contents. The file was not opened.",
  'corrupt-file': 'The file could not be decoded. It may be damaged or truncated.',
  'dimensions-invalid': 'The image reports invalid dimensions and was not opened.',
  'dimensions-too-large':
    'The page is too large ({limit}). Use a lower-resolution image or a smaller page.',
  'pdf-encrypted': 'Encrypted or password-protected PDFs are not supported.',
  'pdf-too-many-pages': 'The PDF has more than {maxPages} pages, which is the current limit.',
  'pdf-no-pages': 'The PDF contains no pages.',
  'raster-budget-exceeded': 'Not enough processing budget to render this page safely.',
  'read-failed': 'The file could not be read. Try selecting it again.',
  'ocr-failed': 'Text recognition failed. You can retry, or reset and choose another file.',
  'ocr-timeout': 'Text recognition took longer than {seconds} s and was stopped. You can retry.',
  'render-failed': 'The page could not be rendered.',
};

export class SafeError extends Error {
  readonly code: SafeErrorCode;
  constructor(code: SafeErrorCode, params: Record<string, string | number> = {}) {
    let msg = MESSAGES[code];
    for (const [k, v] of Object.entries(params)) msg = msg.replace(`{${k}}`, String(v));
    super(msg);
    this.name = 'SafeError';
    this.code = code;
  }
}

/** Convert any thrown value into a SafeError without leaking its message. */
export function toSafeError(err: unknown, fallback: SafeErrorCode): SafeError {
  return err instanceof SafeError ? err : new SafeError(fallback);
}
