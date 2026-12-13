/**
 * Deterministic classification-confidence model (see CONFIDENCE_SCORING.md).
 * The score is a ranking device built from explicit evidence, not a calibrated
 * probability, and it is never shown to users as a percentage.
 */
import { CATALOG, type EntityType, type SelectionPolicy } from '../catalog';
import type { ConfidenceLevel } from '../types';

export const SCORE = {
  validationPass: 0.15,
  validationFail: -0.3,
  label: 0.25,
  negative: -0.35,
  repaired: -0.1,
  lowOcr: -0.15,
  multiSource: 0.05,
  /** A nearby label names a different sensitive field. */
  conflict: -0.15,
  /** Ambiguous findings without a label are capped below "high". */
  ambiguousCap: 0.79,
  high: 0.8,
  medium: 0.5,
  lowOcrThreshold: 60,
} as const;

export const clampScore = (s: number) => Math.max(0, Math.min(0.99, Math.round(s * 1000) / 1000));

export function levelOf(score: number): ConfidenceLevel {
  return score >= SCORE.high ? 'high' : score >= SCORE.medium ? 'medium' : 'low';
}

/**
 * Default selection: high → selected unless the policy is "suggest"; medium →
 * selected only with "select-medium"; low → never. Experimental entities and
 * ambiguous findings without context are never pre-selected.
 */
export function defaultSelected(
  entity: EntityType,
  level: ConfidenceLevel,
  opts: { policy?: SelectionPolicy; ambiguousWithoutContext?: boolean } = {},
): boolean {
  const info = CATALOG[entity];
  if (info.status === 'experimental' || opts.ambiguousWithoutContext) return false;
  const policy = opts.policy ?? info.policy;
  if (policy === 'suggest') return false;
  if (level === 'high') return true;
  if (level === 'medium') return policy === 'select-medium';
  return false;
}
