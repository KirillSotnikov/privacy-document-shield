import type { CandidateCategory, DocumentKind } from '../types/contracts';

export const CATEGORY_LABEL: Record<CandidateCategory, string> = {
  email: 'Email',
  phone: 'Phone',
  date: 'Date',
};

export const KIND_LABEL: Record<DocumentKind, string> = { png: 'PNG', jpeg: 'JPEG', pdf: 'PDF' };

/** Human-readable Tesseract stage names (stages come from the OCR engine itself). */
export function ocrStageLabel(status: string): string {
  switch (status) {
    case 'loading tesseract core':
      return 'Loading local OCR engine';
    case 'initializing tesseract':
    case 'initialized tesseract':
      return 'Initialising OCR engine';
    case 'loading language traineddata':
    case 'loaded language traineddata':
      return 'Loading local English model';
    case 'initializing api':
    case 'initialized api':
      return 'Preparing recogniser';
    case 'recognizing text':
      return 'Recognising text';
    default:
      return 'Starting OCR';
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / 1024 / 1024).toFixed(2)} MiB`;
}
