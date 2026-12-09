/**
 * Public entry point of the Sensitive Information Detection Engine.
 */
import { DetectionEngine } from './engine/engine';
import { layoutRecognizer } from './engine/layout';
import { RecognizerRegistry } from './engine/registry';
import { contactRecognizers } from './recognizers/contact';
import { digitalRecognizers } from './recognizers/digital';
import { financialRecognizers } from './recognizers/financial';
import { governmentRecognizers } from './recognizers/government';
import type { Recognizer, Feature } from './engine/core';

export { DetectionEngine, applyProfile, type AnalyzedCandidate } from './engine/engine';
export { RecognizerRegistry } from './engine/registry';
export { buildTextPage, type TextPage } from './text/textPage';
export { PROFILES, PROFILE_ORDER, type DetectionProfile, type ProfileId } from './profiles';
export type { Candidate, DocumentFinding, ConfidenceLevel, SensitiveCategory } from './types';

export const DEFAULT_RECOGNIZERS: Recognizer[] = [
  layoutRecognizer,
  ...contactRecognizers,
  ...governmentRecognizers,
  ...financialRecognizers,
  ...digitalRecognizers,
];

export function createDefaultRegistry(): RecognizerRegistry {
  return new RecognizerRegistry(DEFAULT_RECOGNIZERS);
}

export function createEngine(features: ReadonlySet<Feature> = new Set()): DetectionEngine {
  return new DetectionEngine(createDefaultRegistry(), { features });
}
