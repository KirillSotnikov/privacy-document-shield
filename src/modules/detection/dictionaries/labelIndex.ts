/**
 * Compiled label matchers. Phrases are escaped (no user-controlled regex),
 * sorted longest-first so "company name" beats "name", and bounded by a
 * non-letter on both sides. Inputs are folded with foldLabel (length-preserving).
 */
import { foldLabel } from '../text/normalize';
import { LABELS, type LabelEntry } from './labels';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');

const byKey = new Map<string, LabelEntry>();
for (const entry of LABELS) {
  for (const p of entry.phrases) {
    const key = foldLabel(p).replace(/\s+/g, ' ');
    if (!byKey.has(key)) byKey.set(key, entry);
  }
}
const phrases = [...byKey.keys()].sort((a, b) => b.length - a.length);
const ALT = phrases.map(esc).join('|');
/** Optional "number" suffix after a label ("Passport No.", "Account #", "Nr"). */
const SUFFIX = '(?:\\s*(?:no|nr|num|number|numer|nummer|#|n°|№|id|code))?\\.?';

/** Label at the start of a string; group 1 = phrase, group 2 = separator. */
export const LABEL_AT_START = new RegExp(`^(${ALT})(?![\\p{L}\\d])${SUFFIX}\\s*([:#=]|\\s-\\s)?\\s*`, 'u');
/** Label at the end of a string (left context of a value). */
export const LABEL_AT_END = new RegExp(`(?:^|[^\\p{L}\\d])(${ALT})${SUFFIX}\\s*[:#=-]?\\s*$`, 'u');

export function lookupLabel(phrase: string): LabelEntry | undefined {
  return byKey.get(foldLabel(phrase).replace(/\s+/g, ' '));
}

export interface LabelHit {
  entry: LabelEntry;
  /** Canonical phrase (from the dictionary, never document text beyond the label). */
  phrase: string;
  /** Characters consumed in the original string (label + suffix + separator + spaces). */
  length: number;
  /** A ':', '#', '=' or ' - ' separator followed the label. */
  separated: boolean;
}

export function labelAtStart(text: string): LabelHit | null {
  if (!text || text.length > 4000) return null;
  const m = LABEL_AT_START.exec(foldLabel(text));
  if (!m) return null;
  const entry = byKey.get(m[1]!.replace(/\s+/g, ' '));
  if (!entry) return null;
  return { entry, phrase: m[1]!.replace(/\s+/g, ' '), length: m[0].length, separated: !!m[2] };
}

export function labelAtEnd(text: string): LabelHit | null {
  const tail = text.slice(-120);
  const m = LABEL_AT_END.exec(foldLabel(tail));
  if (!m) return null;
  const entry = byKey.get(m[1]!.replace(/\s+/g, ' '));
  if (!entry) return null;
  return { entry, phrase: m[1]!.replace(/\s+/g, ' '), length: m[0].length, separated: true };
}

/** Whole string is just a label (+ optional suffix/colon). */
export function isWholeLabel(text: string): LabelHit | null {
  const hit = labelAtStart(text);
  return hit && hit.length >= text.trimEnd().length ? hit : null;
}
