/**
 * Layout analyzer: label–value pairs found from geometry.
 *
 *  - "Label: value" in one cell (several pairs per cell are supported);
 *  - label cell followed by a value cell in the same row (form columns);
 *  - label above value (stacked forms);
 *  - table header cell → values in the cells below it (column);
 *  - multi-line addresses (aligned continuation rows).
 *
 * The label decides the entity type; the value must look like a value of the
 * label's kind (values.ts), otherwise nothing is produced.
 */
import type { EntityType } from '../catalog';
import { isWholeLabel, labelAtStart, type LabelHit } from '../dictionaries/labelIndex';
import type { ValueKind } from '../dictionaries/labels';
import { cellBelow, type Cell, type Span, type TextPage } from '../text/textPage';
import { displayLabel } from './context';
import { ev, type RawFinding, type Recognizer } from './core';
import { ENTITY_VALIDATORS, validateEntity } from './entityValidators';
import { extractValue } from './values';

const BASE: Record<ValueKind, number> = {
  name: 0.8, date: 0.85, address: 0.8, 'short-text': 0.75, 'free-text': 0.6, id: 0.8, digits: 0.82, money: 0.8,
  secret: 0.9, code: 0.85, phone: 0.85, url: 0.75, handle: 0.75, number: 0.8, blood: 0.85, expiry: 0.85,
  postal: 0.8, plate: 0.8, booking: 0.78, icd: 0.85, dose: 0.6, words: 0.6,
};

/** Kinds whose values are validated strongly enough to accept "Label value" without a separator. */
const STRONG = new Set<ValueKind>(['date', 'id', 'digits', 'code', 'phone', 'money', 'number', 'blood', 'expiry', 'postal', 'icd', 'dose', 'booking', 'name']);
/** Kinds that may continue down a table column. */
const COLUMN = new Set<ValueKind>(['name', 'date', 'id', 'digits', 'code', 'phone', 'money', 'number', 'postal', 'plate', 'booking', 'icd', 'blood', 'expiry', 'handle', 'url', 'secret']);

const tokenStarts = (text: string) => {
  const out: number[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && out.length < 200) out.push(m.index);
  return out;
};

/** Cut `text` at the first later token that starts a field label (so "Name: Ann Lee  Phone: …" stops at "Phone"). */
function cutAtNextLabel(text: string, from: number): number {
  for (const s of tokenStarts(text)) {
    if (s <= from) continue;
    const h = labelAtStart(text.slice(s));
    if (h && (h.separated || h.entry.entity !== null || h.phrase.includes(' '))) return s;
  }
  return text.length;
}

function acceptsInline(text: string, hit: LabelHit, kind: ValueKind, entity: EntityType | null): boolean {
  if (hit.separated) return true;
  if (!STRONG.has(kind)) return false;
  // Without ':' the caption must be unambiguous: several words ("Date of birth"), a number
  // suffix ("Passport No."), or an entity whose value is checksum-validated ("PESEL …").
  // Single words such as "Visa" or "Tel" alone are too ambiguous.
  const consumed = text.slice(0, hit.length).trimEnd().length;
  const hasSuffix = consumed > hit.phrase.length;
  return hit.phrase.includes(' ') || hasSuffix || (entity !== null && entity in ENTITY_VALIDATORS);
}

function makeFinding(entity: EntityType, kind: ValueKind, hit: LabelHit, spans: Span[], where: string, digits?: string, repaired?: boolean): RawFinding {
  const value = spans.map((s) => s.cell.text.slice(s.start, s.end)).join(' ');
  const v = validateEntity(entity, digits ?? value);
  const evidence = [ev('label', `Labelled “${displayLabel(hit.phrase)}”`)];
  if (where !== 'inline') evidence.push(ev('geometry', where === 'below' ? 'Value below its label' : where === 'column' ? 'Value in a labelled table column' : 'Value next to its label'));
  if (v.result === 'pass') evidence.push(ev('validation-pass', `${v.name} passed`));
  if (v.result === 'fail') evidence.push(ev('validation-fail', `${v.name} failed`));
  if (repaired) evidence.push(ev('ocr-repair', 'Matched after correcting likely OCR character errors'));
  return {
    entityType: entity,
    spans,
    base: BASE[kind],
    methods: v.result ? ['layout', 'dictionary', 'context', 'validation'] : ['layout', 'dictionary', 'context'],
    evidence,
    validation: v.result,
    repaired,
    labelDerived: true,
  };
}

/** Rows below an address value that continue it (aligned, unlabelled, address-like). */
function addressContinuation(page: TextPage, cell: Cell, startX: number): Span[] {
  const spans: Span[] = [];
  let cur = cell;
  for (let i = 0; i < 2; i++) {
    const below = cellBelow(page, cur, 1.2);
    if (!below || Math.abs(below.bbox.x0 - startX) > page.rows[cur.row]!.height * 2) break;
    const t = below.text;
    if (labelAtStart(t) || t.length > 80) break;
    const looksLikeAddress = /\d/.test(t) || /,\s*[A-Z]{2}\b/.test(t) || /^[\p{Lu}][\p{L} .'-]+,\s*[\p{L} .'-]+$/u.test(t);
    if (!looksLikeAddress) break;
    spans.push({ cell: below, start: 0, end: t.length });
    cur = below;
  }
  return spans;
}

export function findLabelValues(page: TextPage): RawFinding[] {
  const out: RawFinding[] = [];
  const consumed = new Set<Cell>();

  const emitInCell = (cell: Cell, hit: LabelHit, valueFrom: number, where: 'inline' | 'next' | 'below' | 'column'): number | null => {
    const entry = hit.entry;
    const end = cutAtNextLabel(cell.text, valueFrom);
    const rest = cell.text.slice(valueFrom, end);
    const r = extractValue(entry, rest);
    if (!r) return null;
    const start = valueFrom + r.start;
    const stop = valueFrom + r.end;
    if (entry.entity) {
      const spans: Span[] = [{ cell, start, end: stop }];
      if (entry.kind === 'address' && stop >= cell.text.trimEnd().length - 1) {
        const tokIdx = cell.starts.findIndex((s, i) => s <= start && start < cell.ends[i]!);
        const x = cell.tokens[Math.max(0, tokIdx)]!.bbox.x0;
        spans.push(...addressContinuation(page, cell, x));
      }
      out.push(makeFinding(entry.entity, entry.kind, hit, spans, where, r.digits, r.repaired));
    }
    return stop;
  };

  for (const row of page.rows) {
    const headerCells = row.cells.filter((c) => isWholeLabel(c.text));
    const isTableHeader = headerCells.length >= 2;
    for (const cell of row.cells) {
      if (consumed.has(cell)) continue;
      const whole = isWholeLabel(cell.text);
      if (whole) {
        // Label alone in its cell: value is the next cell on the row, or the cell below.
        const next = row.cells[cell.index + 1];
        const nextGap = next ? next.bbox.x0 - cell.bbox.x1 : Infinity;
        if (next && !isWholeLabel(next.text) && nextGap < page.widthPx * 0.25) {
          if (emitInCell(next, whole, 0, 'next') !== null) consumed.add(next);
          continue;
        }
        let below = cellBelow(page, cell);
        let n = 0;
        while (below && !isWholeLabel(below.text) && !labelAtStart(below.text)?.separated && n < (isTableHeader && COLUMN.has(whole.entry.kind) ? 60 : 1)) {
          if (emitInCell(below, whole, 0, n === 0 && !isTableHeader ? 'below' : 'column') === null) break;
          consumed.add(below);
          below = cellBelow(page, below);
          n++;
        }
        continue;
      }
      // One or more "Label: value" pairs inside the cell.
      let pos = 0;
      const starts = tokenStarts(cell.text);
      for (const s of starts) {
        if (s < pos) continue;
        const hit = labelAtStart(cell.text.slice(s));
        if (!hit) continue;
        if (s > 0 && !hit.separated) continue;
        if (!acceptsInline(cell.text.slice(s), hit, hit.entry.kind, hit.entry.entity)) continue;
        const stop = emitInCell(cell, hit, s + hit.length, 'inline');
        if (stop !== null) pos = stop;
      }
    }
  }
  return out;
}

export const layoutRecognizer: Recognizer = {
  id: 'layout.label-value',
  version: '1.0.0',
  description: 'Label–value pairs from geometry (same line, next cell, below, table columns, multi-line addresses)',
  entityTypes: [],
  kind: 'label-value',
  languages: ['en', 'pl', 'de', 'uk'],
  find: findLabelValues,
};
