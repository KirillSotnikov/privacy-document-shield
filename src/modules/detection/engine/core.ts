/**
 * Recognizer contract and the internal finding type. A recognizer is a pure
 * function of a TextPage; adding one never requires changes to the engine.
 */
import type { EntityType } from '../catalog';
import type { TextPage, Span } from '../text/textPage';
import type { DetectionMethod, Evidence } from '../types';

export type Feature = 'native-text' | 'barcode';

export interface RawFinding {
  entityType: EntityType;
  spans: Span[];
  /** Base score before context/validation modifiers. */
  base: number;
  methods: DetectionMethod[];
  evidence: Evidence[];
  validation?: 'pass' | 'fail';
  /** OCR confusable characters were repaired before validation. */
  repaired?: boolean;
  /** Finding was produced from a label (context already accounted for). */
  labelDerived?: boolean;
  /**
   * Structurally ambiguous (e.g. 11 digits that pass the PESEL checksum):
   * without a positive label it is never high confidence and never pre-selected.
   */
  ambiguous?: boolean;
  /** Drop the finding unless a positive label is found nearby. */
  requireContext?: boolean;
  /** Label entities that count as positive context (default: [entityType]). */
  contextEntities?: EntityType[];
  /** If one of these label entities is found nearby, switch to it. */
  reclassify?: EntityType[];
  /** Extra negative-context pattern (lower-cased surrounding text). */
  negative?: RegExp;
  /** Display label override, e.g. "GitHub token". */
  label?: string;
}

export interface Recognizer {
  id: string;
  version: string;
  /** One-line description (docs / registry listing). */
  description: string;
  entityTypes: EntityType[];
  kind: 'pattern' | 'label-value' | 'block';
  countries?: string[];
  languages?: string[];
  requires?: Feature[];
  find(page: TextPage): RawFinding[];
}

/** Bounded global regex iteration (string length is capped by the TextPage). */
export function* matches(re: RegExp, text: string): Generator<RegExpExecArray> {
  const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
  const g = new RegExp(re.source, flags.includes('d') ? flags : `${flags}d`);
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = g.exec(text)) && n++ < 500) {
    if (m[0].length === 0) g.lastIndex++;
    yield m;
  }
}

/** [start, end) of a capture group (requires the 'd' flag, added by `matches`). */
export function groupRange(m: RegExpExecArray, group: number): [number, number] {
  const r = m.indices?.[group];
  return r ? [r[0], r[1]] : [m.index, m.index + m[0].length];
}

export const ev = (kind: Evidence['kind'], label: string): Evidence => ({ kind, label });
