/**
 * Download name for an export: `<original stem>-redacted.pdf` (or `.png`).
 *
 * The browser never writes over the source file (downloads go to a new file
 * chosen by the browser), and the name is reduced to a safe character set so it
 * cannot contain path separators or control characters.
 */
export const FALLBACK_STEM = 'document';

export function redactedFileName(originalName: string, format: 'pdf' | 'png' = 'pdf'): string {
  const base = originalName.split(/[\\/]/).pop() ?? '';
  const stem = base.replace(/\.[^.]*$/, '');
  const safe = stem
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}._ -]+/gu, '-')
    .replace(/\s+/g, ' ')
    .replace(/-{2,}/g, '-')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
    .slice(0, 80);
  return `${safe || FALLBACK_STEM}-redacted.${format}`;
}
