/**
 * Shared detection types. A detection *candidate* is a suggestion only: it is
 * never applied by itself. Selection and approval live in the review model.
 *
 * Raw values (`text`) are transient, in-memory only: they are never logged,
 * persisted, sent anywhere or written into benchmark/report output.
 */
import type { NormalizedRect, PixelBox } from '../../types/contracts';
import type { EntityType } from './catalog';

export type { EntityType } from './catalog';

export type SensitiveCategory =
  | 'personal'
  | 'contact'
  | 'government'
  | 'financial'
  | 'medical'
  | 'employment'
  | 'digital'
  | 'commercial'
  | 'transport'
  | 'visual'
  | 'custom';

/** Classification confidence (NOT OCR confidence, NOT a probability). */
export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type DetectionMethod =
  | 'pattern'
  | 'validation'
  | 'context'
  | 'layout'
  | 'dictionary'
  | 'ocr'
  | 'native-text'
  | 'barcode'
  | 'custom-search';

export type EvidenceKind =
  | 'format'
  | 'validation-pass'
  | 'validation-fail'
  | 'label'
  | 'negative-context'
  | 'ocr-repair'
  | 'low-ocr'
  | 'multi-source'
  | 'entropy'
  | 'barcode'
  | 'geometry';

/** Human-readable reason. Never contains the detected value. */
export interface Evidence {
  kind: EvidenceKind;
  label: string;
}

/** Whole OCR words → reliable; part of a word or font-metric boxes → approximate. */
export type GeometryReliability = 'reliable' | 'approximate';

export type TextSource = 'ocr' | 'native';

export interface Candidate {
  /** Deterministic for the same occurrence (stable across profile changes). */
  id: string;
  pageIndex: number;
  entityType: EntityType;
  category: SensitiveCategory;
  /** User-facing name, e.g. "GitHub token" (defaults to the catalog name). */
  label: string;
  /** Union of all regions (what a suggestion redaction covers). */
  region: NormalizedRect;
  /** One region per line for multi-line entities. */
  regions: NormalizedRect[];
  pixelBox: PixelBox;
  /** Covered token ids. */
  spanIds: string[];
  /** Transient matched text. Never logged or persisted. */
  text: string;
  /** Lowest OCR confidence of the covered words (0–100); 100 for native text. */
  minOcrConfidence: number;
  recognizerId: string;
  recognizerVersion: string;
  methods: DetectionMethod[];
  confidence: ConfidenceLevel;
  /** Internal deterministic score in [0,1] (ranking only; see CONFIDENCE_SCORING.md). */
  score: number;
  geometry: GeometryReliability;
  evidence: Evidence[];
  /** Show a masked preview by default (credentials and similar). */
  secret: boolean;
  /** Initial selection computed from confidence, entity policy and profile. */
  defaultSelected: boolean;
  country?: string;
}

/** Hidden-content / metadata findings: no page geometry, never masked. */
export type FindingStatus = 'found' | 'not-found' | 'not-inspected' | 'failed';

export interface DocumentFinding {
  id: string;
  /** Stable kind key, e.g. 'pdf-metadata', 'hidden-text', 'exif-gps'. */
  kind: string;
  status: FindingStatus;
  /** Short user-facing title. */
  label: string;
  /** Optional one-line detail (never raw sensitive values). */
  detail?: string;
  pageIndex?: number;
  /** True when this item is personal or sensitive in nature (e.g. GPS, author). */
  sensitive?: boolean;
}
