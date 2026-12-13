import type { DocumentKind } from '../types/contracts';
import type { PageScanState } from '../modules/session/processing';
import { CATALOG, type EntityType } from '../modules/detection/catalog';
import type { ConfidenceLevel, SensitiveCategory } from '../modules/detection/types';

export { CATEGORY_NAME, CATEGORY_ORDER } from '../modules/detection/catalog';

export const entityName = (e: EntityType): string => CATALOG[e].name;
export const categoryOf = (e: EntityType): SensitiveCategory => CATALOG[e].category;

export const CONFIDENCE_LABEL: Record<ConfidenceLevel, string> = {
  high: 'High confidence',
  medium: 'Medium confidence',
  low: 'Less likely',
};

/** Masked preview for secrets: first 2 and last 2 characters, never the whole value. */
export function maskSecret(text: string): string {
  const t = text.trim();
  if (t.length <= 6) return '•'.repeat(Math.max(4, t.length));
  return `${t.slice(0, 2)}${'•'.repeat(Math.min(12, t.length - 4))}${t.slice(-2)}`;
}

export const KIND_LABEL: Record<DocumentKind, string> = { png: 'PNG', jpeg: 'JPEG', pdf: 'PDF' };

/** Human-readable Tesseract stage names (stages come from the OCR engine itself). */
export function ocrStageLabel(status: string): string {
  switch (status) {
    case 'loading tesseract core':
      return 'Loading local text recognition';
    case 'initializing tesseract':
    case 'initialized tesseract':
    case 'initializing api':
    case 'initialized api':
      return 'Starting text recognition';
    case 'loading language traineddata':
    case 'loaded language traineddata':
      return 'Loading local English model';
    case 'recognizing text':
      return 'Reading text';
    default:
      return 'Preparing page';
  }
}

export function pageStatusLabel(p: PageScanState): string {
  switch (p.status) {
    case 'queued':
      return 'Waiting to scan';
    case 'scanning':
      return 'Scanning';
    case 'done':
      return 'Scanned';
    case 'failed':
      return p.manualReview ? 'Not scanned · manual review' : 'Scan failed';
    case 'cancelled':
      return p.manualReview ? 'Not scanned · manual review' : 'Not scanned';
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Compact page list: [0,1,2,4] → "1–3, 5" (one-based). */
export function pageList(pages: readonly number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++;
    parts.push(i === j ? `${sorted[i]! + 1}` : `${sorted[i]! + 1}–${sorted[j]! + 1}`);
    i = j;
  }
  return parts.join(', ');
}
