/**
 * Generates docs/detection/SUPPORTED_ENTITIES.md and
 * docs/detection/results/entity-coverage.json from the catalog and the
 * registry, so the documentation can never drift from the code
 * (tests/unit/catalog.test.ts fails when they differ; run with
 * UPDATE_DETECTION_DOCS=1 to regenerate).
 */
import { CATALOG, CATEGORY_NAME, CATEGORY_ORDER, ENTITY_TYPES, type EntityStatus, type EntityType } from './catalog';
import type { Recognizer } from './engine/core';

const POLICY_TEXT = { 'select-medium': 'Selected (high + medium)', 'select-high': 'Selected (high only)', suggest: 'Listed, not pre-selected' } as const;

export function recognizersFor(entity: EntityType, recognizers: readonly Recognizer[]): string[] {
  const ids = recognizers.filter((r) => r.kind !== 'label-value' && r.entityTypes.includes(entity)).map((r) => r.id);
  return ids;
}

export function entityCoverage(recognizers: readonly Recognizer[], labelEntities: ReadonlySet<EntityType>) {
  return ENTITY_TYPES.map((e) => {
    const i = CATALOG[e];
    const rec = recognizersFor(e, recognizers);
    if (labelEntities.has(e)) rec.unshift('layout.label-value');
    if (['QR_CODE', 'BARCODE', 'PDF417_BARCODE', 'DATA_MATRIX'].includes(e)) rec.push('visual.zxing');
    if (e === 'CUSTOM_TEXT') rec.push('custom.search');
    const basis = rec.length === 0 ? 'none' : rec.every((x) => x === 'layout.label-value') ? 'label only' : rec.some((x) => x.startsWith('visual')) ? 'visual' : rec.includes('custom.search') ? 'search' : 'pattern';
    return {
      entity: e,
      name: i.name,
      category: i.category,
      status: i.status,
      defaultSelection: i.policy,
      secret: !!('secret' in i && i.secret),
      method: i.method,
      countries: 'countries' in i ? i.countries : undefined,
      limits: 'limits' in i ? i.limits : undefined,
      basis,
      recognizers: rec,
    };
  });
}

export function supportedEntitiesMarkdown(recognizers: readonly Recognizer[], labelEntities: ReadonlySet<EntityType>): string {
  const rows = entityCoverage(recognizers, labelEntities);
  const count = (s: EntityStatus) => rows.filter((r) => r.status === s).length;
  const out: string[] = [
    '# Supported entities',
    '',
    '> Generated from `src/modules/detection/catalog.ts` and the recognizer registry by',
    '> `tests/unit/catalog.test.ts` (`UPDATE_DETECTION_DOCS=1 npx vitest run --project unit tests/unit/catalog.test.ts`).',
    '> Do not edit by hand.',
    '',
    `Totals: **${count('implemented')} implemented**, ${count('experimental')} experimental, ${count('manual')} manual-only, ${count('deferred')} deferred.`,
    '',
    `Of the implemented entities, ${rows.filter((r) => r.status === 'implemented' && r.basis === 'label only').length} are detected **only when a field label is present** ("label only" below: e.g. \`Employee ID: …\`). They share one generic, unit-tested label–value mechanism; most of them have no entity-specific test and are not individually measured in the benchmark. The remaining ${rows.filter((r) => r.status === 'implemented' && r.basis !== 'label only').length} have their own pattern, validator, visual decoder or search path.`,
    '',
    'Status meanings:',
    '',
    '- **implemented** — automatic detection with unit tests; quality measured in the benchmark where the synthetic corpus covers it (see BENCHMARK_RESULTS.md).',
    '- **experimental** — automatic but not quality-gated; never pre-selected.',
    '- **manual** — no automatic detection: use Find text or draw a redaction.',
    '- **deferred** — not available in this version (see MODEL_EVALUATION.md).',
    '',
    'Detection confirms a *format* (and a checksum where one exists). It never proves that an identifier is genuine, issued or belongs to the person on the page, and a missed entity is always possible.',
    '',
  ];
  for (const cat of CATEGORY_ORDER) {
    const items = rows.filter((r) => r.category === cat);
    if (!items.length) continue;
    out.push(`## ${CATEGORY_NAME[cat]}`, '', '| Entity | Status | Basis | Default selection | How it is detected | Recognizers |', '|---|---|---|---|---|---|');
    for (const r of items) {
      const how = [r.method, r.countries ? `Countries: ${r.countries.join(', ')}.` : '', r.limits ? `Limits: ${r.limits}` : ''].filter(Boolean).join(' ').replace(/\|/g, '\\|');
      out.push(`| ${r.name} (\`${r.entity}\`)${r.secret ? ' 🔒' : ''} | ${r.status} | ${r.basis} | ${r.status === 'implemented' || r.status === 'experimental' ? (r.status === 'experimental' ? 'Listed, not pre-selected' : POLICY_TEXT[r.defaultSelection]) : '—'} | ${how} | ${r.recognizers.map((x) => `\`${x}\``).join(', ') || '—'} |`);
    }
    out.push('');
  }
  out.push('🔒 = treated as a secret: the value is masked in the panel until you choose to show it.', '');
  return out.join('\n');
}
