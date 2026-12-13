/**
 * Declarative pattern recognizers: a linear, bounded regular expression run
 * per cell, an optional validator, and context rules. Patterns must avoid
 * nested unbounded quantifiers (enforced by tests/unit/redos.test.ts).
 */
import type { EntityType } from '../catalog';
import { repairDigits } from '../text/normalize';
import type { Cell, TextPage } from '../text/textPage';
import { ev, groupRange, matches, type RawFinding, type Recognizer } from './core';

export type ValidateResult =
  | 'pass'
  | 'fail'
  | 'drop'
  | undefined
  | {
      validation?: 'pass' | 'fail';
      drop?: boolean;
      entity?: EntityType;
      label?: string;
      requireContext?: boolean;
      ambiguous?: boolean;
      base?: number;
      evidence?: string;
      /** The value was matched only after tolerating a likely OCR error (lowers confidence); the label explains it. */
      repaired?: string;
      /** Override the value range (relative to the match value start). */
      start?: number;
      end?: number;
    };

export interface PatternSpec {
  id: string;
  version?: string;
  description: string;
  entity: EntityType;
  /** Additional entity types this recognizer may emit (via validate/reclassify). */
  emits?: EntityType[];
  re: RegExp;
  /** Capture group holding the value (default 0 = whole match). */
  group?: number;
  base: number;
  /** Format evidence label, e.g. "Email address format". */
  format: string;
  validate?: (value: string, m: RegExpExecArray) => ValidateResult;
  /** Name of the validation for evidence ("Luhn checksum"). */
  validationName?: string;
  /** Also try after OCR digit-confusable repair (identifier recognizers only). */
  repair?: boolean;
  requireContext?: boolean;
  ambiguous?: boolean;
  contextEntities?: EntityType[];
  reclassify?: EntityType[];
  negative?: RegExp;
  label?: string;
  countries?: string[];
  languages?: string[];
}

/** Repair digit confusables token by token (length-preserving, so offsets stay valid). */
export function repairedCellText(cell: Cell): string | null {
  let changed = false;
  const parts = cell.tokens.map((t) => {
    const r = repairDigits(t.text);
    if (r?.repaired && r.text.length === t.text.length) {
      changed = true;
      return r.text;
    }
    return t.text;
  });
  return changed ? parts.join(' ') : null;
}

export function patternRecognizer(spec: PatternSpec): Recognizer {
  const group = spec.group ?? 0;
  return {
    id: spec.id,
    version: spec.version ?? '1.0.0',
    description: spec.description,
    entityTypes: [spec.entity, ...(spec.emits ?? []), ...(spec.reclassify ?? [])],
    kind: 'pattern',
    countries: spec.countries,
    languages: spec.languages,
    find(page: TextPage) {
      const out: RawFinding[] = [];
      for (const row of page.rows) {
        for (const cell of row.cells) {
          const seen = new Set<string>();
          const variants: [string, boolean][] = [[cell.text, false]];
          if (spec.repair) {
            const r = repairedCellText(cell);
            if (r) variants.push([r, true]);
          }
          for (const [text, repaired] of variants) {
            for (const m of matches(spec.re, text)) {
              let [s, e] = groupRange(m, group);
              const value = text.slice(s, e);
              const v = spec.validate?.(value, m);
              if (v === 'drop' || (typeof v === 'object' && v.drop)) continue;
              const obj = typeof v === 'object' ? v : undefined;
              if (obj?.start !== undefined) [s, e] = [s + obj.start, s + (obj.end ?? e - s)];
              const key = `${s}:${e}`;
              if (seen.has(key)) continue;
              seen.add(key);
              const validation = typeof v === 'string' ? (v as 'pass' | 'fail') : obj?.validation;
              const evidence = [ev('format', obj?.evidence ?? spec.format)];
              if (validation === 'pass' && spec.validationName) evidence.push(ev('validation-pass', `${spec.validationName} passed`));
              if (validation === 'fail' && spec.validationName) evidence.push(ev('validation-fail', `${spec.validationName} failed`));
              if (repaired) evidence.push(ev('ocr-repair', 'Matched after correcting likely OCR character errors'));
              else if (obj?.repaired) evidence.push(ev('ocr-repair', obj.repaired));
              out.push({
                entityType: obj?.entity ?? spec.entity,
                spans: [{ cell, start: s, end: e }],
                base: obj?.base ?? spec.base,
                methods: validation ? ['pattern', 'validation'] : ['pattern'],
                evidence,
                validation,
                repaired: repaired || !!obj?.repaired,
                requireContext: obj?.requireContext ?? spec.requireContext,
                ambiguous: obj?.ambiguous ?? spec.ambiguous,
                contextEntities: spec.contextEntities,
                reclassify: spec.reclassify,
                negative: spec.negative,
                label: obj?.label ?? spec.label,
              });
            }
          }
        }
      }
      return out;
    },
  };
}
