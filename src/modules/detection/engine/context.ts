/**
 * Context analysis for pattern findings: which field label (if any) sits
 * immediately before a value — on the same line, in the previous form cell,
 * or directly above it (label-above-value and table column headers) — and
 * whether nearby text points to a different meaning.
 */
import { isWholeLabel, labelAtEnd, type LabelHit } from '../dictionaries/labelIndex';
import { cellAbove, type Span, type TextPage } from '../text/textPage';

export interface SpanContext {
  label: LabelHit | null;
  where: 'same-line' | 'previous-cell' | 'above' | null;
  /** Lower-cased text BEFORE the value (left in cell, previous cell, cell above) — used for negative context. */
  around: string;
}

export function analyzeContext(page: TextPage, span: Span): SpanContext {
  const { cell, start } = span;
  const row = page.rows[cell.row];
  const left = cell.text.slice(0, start);
  const prev = row && cell.index > 0 ? row.cells[cell.index - 1]! : null;
  const above = cellAbove(page, cell);

  let label: LabelHit | null = null;
  let where: SpanContext['where'] = null;
  const leftLabel = labelAtEnd(left);
  if (leftLabel) [label, where] = [leftLabel, 'same-line'];
  else if (left.trim() === '' && prev) {
    const p = isWholeLabel(prev.text) ?? labelAtEnd(prev.text);
    if (p) [label, where] = [p, 'previous-cell'];
  }
  if (!label && left.trim() === '' && above) {
    const a = isWholeLabel(above.text);
    if (a) [label, where] = [a, 'above'];
  }
  const aboveLabel = above && isWholeLabel(above.text) ? above.text : '';
  const around = `${left.slice(-60)} | ${prev?.text.slice(-60) ?? ''} | ${aboveLabel}`.toLowerCase();
  return { label, where, around };
}

const ACRONYMS = new Set(['iban', 'pesel', 'regon', 'rnokpp', 'unzr', 'nino', 'itin', 'fein', 'imei', 'imsi', 'fico', 'swift', 'swift/bic', 'icd-10', 'icd10', 'i-94', 'd.o.b', 'idnr']);

export function displayLabel(phrase: string): string {
  const p = phrase.trim();
  if (p.length <= 3 || ACRONYMS.has(p)) return p.toUpperCase();
  return p.charAt(0).toUpperCase() + p.slice(1);
}
