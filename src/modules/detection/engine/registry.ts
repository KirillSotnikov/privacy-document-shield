/**
 * Recognizer registry: registration, versioning, enable/disable, filtering by
 * entity / category / country / language, and feature dependencies.
 */
import { CATALOG, type EntityType } from '../catalog';
import type { SensitiveCategory } from '../types';
import type { Feature, Recognizer } from './core';

export interface RegistryFilter {
  entity?: EntityType;
  category?: SensitiveCategory;
  country?: string;
  language?: string;
  kind?: Recognizer['kind'];
}

export class RecognizerRegistry {
  private readonly items = new Map<string, Recognizer>();
  private readonly disabled = new Set<string>();

  constructor(recognizers: Recognizer[] = []) {
    for (const r of recognizers) this.register(r);
  }

  register(r: Recognizer): void {
    if (!/^[a-z0-9.-]+$/.test(r.id)) throw new Error(`Invalid recognizer id: ${r.id}`);
    if (!/^\d+\.\d+\.\d+$/.test(r.version)) throw new Error(`Invalid recognizer version for ${r.id}`);
    if (this.items.has(r.id)) throw new Error(`Recognizer already registered: ${r.id}`);
    for (const e of r.entityTypes) if (!(e in CATALOG)) throw new Error(`Unknown entity ${e} in ${r.id}`);
    this.items.set(r.id, r);
  }

  unregister(id: string): void {
    this.items.delete(id);
    this.disabled.delete(id);
  }

  setEnabled(id: string, enabled: boolean): void {
    if (!this.items.has(id)) throw new Error(`Unknown recognizer: ${id}`);
    if (enabled) this.disabled.delete(id);
    else this.disabled.add(id);
  }

  isEnabled(id: string): boolean {
    return this.items.has(id) && !this.disabled.has(id);
  }

  get(id: string): Recognizer | undefined {
    return this.items.get(id);
  }

  list(filter: RegistryFilter = {}): Recognizer[] {
    return [...this.items.values()].filter((r) => {
      if (filter.kind && r.kind !== filter.kind) return false;
      if (filter.entity && r.kind !== 'label-value' && !r.entityTypes.includes(filter.entity)) return false;
      if (filter.category && r.kind !== 'label-value' && !r.entityTypes.some((e) => CATALOG[e].category === filter.category)) return false;
      if (filter.country && r.countries && !r.countries.includes(filter.country)) return false;
      if (filter.language && r.languages && !r.languages.includes(filter.language)) return false;
      return true;
    });
  }

  /** Enabled recognizers whose feature dependencies are available. */
  active(features: ReadonlySet<Feature> = new Set()): Recognizer[] {
    return [...this.items.values()].filter((r) => !this.disabled.has(r.id) && (r.requires ?? []).every((f) => features.has(f)));
  }
}
