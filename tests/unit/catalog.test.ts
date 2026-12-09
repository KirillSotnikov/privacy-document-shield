/**
 * The entity catalog is the single source for UI labels, profiles, generated
 * docs (SUPPORTED_ENTITIES.md, results/entity-coverage.json) and the registry.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOG, CATEGORY_ORDER, ENTITY_TYPES } from '../../src/modules/detection/catalog';
import { entityCoverage, supportedEntitiesMarkdown } from '../../src/modules/detection/catalogDocs';
import { DEFAULT_RECOGNIZERS } from '../../src/modules/detection';
import { LABELS } from '../../src/modules/detection/dictionaries/labels';
import type { EntityType } from '../../src/modules/detection/catalog';
import { ROOT } from '../helpers/fixtures';

const labelEntities = new Set(LABELS.map((l) => l.entity).filter((e): e is EntityType => e !== null));
const MD = join(ROOT, 'docs/detection/SUPPORTED_ENTITIES.md');
const JSON_PATH = join(ROOT, 'docs/detection/results/entity-coverage.json');

describe('catalog', () => {
  it('every entity has a known category and a non-empty name/method', () => {
    for (const e of ENTITY_TYPES) {
      expect(CATEGORY_ORDER).toContain(CATALOG[e].category);
      expect(CATALOG[e].name.length).toBeGreaterThan(1);
      expect(CATALOG[e].method.length).toBeGreaterThan(3);
    }
  });

  it('implemented entities have at least one detection path; manual/deferred have none in the registry', () => {
    const cov = entityCoverage(DEFAULT_RECOGNIZERS, labelEntities);
    for (const c of cov) {
      if (c.status === 'implemented' || c.status === 'experimental') expect(c.recognizers.length, c.entity).toBeGreaterThan(0);
      if (c.status === 'manual' || c.status === 'deferred') expect(c.recognizers, c.entity).toEqual([]);
    }
  });

  it('label dictionary only refers to implemented or experimental entities', () => {
    for (const e of labelEntities) expect(['implemented', 'experimental'], e).toContain(CATALOG[e].status);
  });

  it('no inference of protected characteristics: special categories are manual-only', () => {
    for (const e of ['RELIGIOUS_INFORMATION', 'POLITICAL_INFORMATION', 'ETHNIC_INFORMATION', 'SEXUAL_ORIENTATION_INFORMATION', 'TRADE_UNION_INFORMATION', 'FACE'] as const)
      expect(['manual', 'deferred']).toContain(CATALOG[e].status);
  });

  it('generated docs are up to date', () => {
    const md = supportedEntitiesMarkdown(DEFAULT_RECOGNIZERS, labelEntities);
    const json = `${JSON.stringify({ generatedFrom: 'src/modules/detection/catalog.ts', entities: entityCoverage(DEFAULT_RECOGNIZERS, labelEntities) }, null, 2)}\n`;
    if (process.env.UPDATE_DETECTION_DOCS === '1') {
      mkdirSync(join(ROOT, 'docs/detection/results'), { recursive: true });
      writeFileSync(MD, md);
      writeFileSync(JSON_PATH, json);
    }
    expect(existsSync(MD)).toBe(true);
    expect(readFileSync(MD, 'utf8')).toBe(md);
    expect(readFileSync(JSON_PATH, 'utf8')).toBe(json);
  });
});
