/**
 * Detection benchmark: Method A (legacy baseline detector) vs Method B (the
 * detection engine) on the SAME real Tesseract OCR output of the synthetic
 * corpus (scripts/benchmark/generate_corpus.py). See
 * docs/detection/BENCHMARK_METHODOLOGY.md.
 *
 *   BENCH_SPLIT=dev      (default) development split only; prints a summary
 *   BENCH_SPLIT=all      dev + held-out; writes docs/detection/results/*
 *   BENCH_OUT=<dir>      write all result files to <dir> (any split)
 *
 * Week 6 additions (frozen before the held-out run, see 03_EXPERIMENTAL_PROTOCOL):
 *  - shared-scope comparison: only the three types the legacy baseline A was
 *    built for (e-mail, phone, calendar date), matched by class on both sides;
 *  - per-template (document type) breakdown;
 *  - raw per-page predictions and match decisions (boxes and types only).
 *
 * Output never contains detected values: only entity names, counts, rates and
 * timings. OCR results are cached in benchmark/ocr-cache (gitignored, synthetic).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, totalmem, type as osType, release } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorker, OEM, type Worker } from 'tesseract.js';
import { toOcrPageResult, type TesseractPageLike } from '../../src/modules/ocr/spans';
import { detectCandidates as legacyDetect } from '../../src/modules/detection/detect';
import { analyzeOcrPage } from '../../src/modules/detection/pagePipeline';
import { applyProfile, createEngine, PROFILES } from '../../src/modules/detection';
import { CATALOG, type EntityType } from '../../src/modules/detection/catalog';
import type { OcrPageResult } from '../../src/types/contracts';
import { ROOT } from '../helpers/fixtures';

const CORPUS = join(ROOT, 'benchmark/corpus');
const CACHE = join(ROOT, 'benchmark/ocr-cache');
const RESULTS = process.env.BENCH_OUT ?? join(ROOT, 'docs/detection/results');
const SPLIT = process.env.BENCH_SPLIT ?? 'dev';
const WRITE = SPLIT === 'all' || !!process.env.BENCH_OUT;

interface GtField { entity: EntityType; alt: EntityType[]; group: 'G1' | 'G2' | 'G3' | 'R'; text: string; bbox: [number, number, number, number] }
interface GtPage { id: string; split: 'dev' | 'heldout'; template: string; condition: 'clean' | 'degraded'; font: string; negative: boolean; file: string; fields: GtField[] }
interface Pred { entity: EntityType; box: [number, number, number, number]; selected: boolean }
/**
 * A = legacy baseline (every candidate was auto-selected).
 * B-any = every engine candidate, including low confidence (hidden by default).
 * B-listed = candidates listed by default (high + medium confidence) — the gate view for G1–G4.
 * B-selected = candidates pre-selected for redaction by the General profile — the gate view for G5.
 */
type Method = 'A' | 'B-any' | 'B-listed' | 'B-selected';
const METHODS: Method[] = ['A', 'B-any', 'B-listed', 'B-selected'];

const manifest = existsSync(join(CORPUS, 'manifest.json')) ? (JSON.parse(readFileSync(join(CORPUS, 'manifest.json'), 'utf8')) as { pages: GtPage[] }) : null;

let worker: Worker | null = null;
async function ocrPage(p: GtPage): Promise<{ ocr: OcrPageResult; ocrMs: number }> {
  const cacheFile = join(CACHE, `${p.id}.json`);
  if (existsSync(cacheFile)) return JSON.parse(readFileSync(cacheFile, 'utf8'));
  worker ??= await createWorker('eng', OEM.LSTM_ONLY, { langPath: join(ROOT, 'node_modules/@tesseract.js-data/eng/4.0.0_best_int'), cacheMethod: 'none', gzip: true });
  const bytes = readFileSync(join(CORPUS, p.file));
  const t0 = performance.now();
  const res = await worker.recognize(bytes, {}, { blocks: true, text: false });
  const ocrMs = performance.now() - t0;
  const ocr = toOcrPageResult(res.data as unknown as TesseractPageLike, 0, 1530, 1980, ocrMs);
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(cacheFile, JSON.stringify({ ocr, ocrMs }));
  return { ocr, ocrMs };
}

const LEGACY: Record<string, EntityType> = { email: 'EMAIL_ADDRESS', phone: 'PHONE_NUMBER', date: 'DATE' };

function area(b: readonly number[]) {
  return Math.max(0, b[2]! - b[0]!) * Math.max(0, b[3]! - b[1]!);
}
function inter(a: readonly number[], b: readonly number[]) {
  return area([Math.max(a[0]!, b[0]!), Math.max(a[1]!, b[1]!), Math.min(a[2]!, b[2]!), Math.min(a[3]!, b[3]!)]);
}
/** Location match: ≥ 50 % of the prediction lies on the field and it covers ≥ 30 % of the field. */
function locMatch(p: Pred, g: GtField) {
  const i = inter(p.box, g.bbox);
  return i / Math.max(1, area(p.box)) >= 0.5 && i / Math.max(1, area(g.bbox)) >= 0.3;
}
const coverage = (p: Pred, g: GtField) => inter(p.box, g.bbox) / Math.max(1, area(g.bbox));
const strictOk = (p: Pred, g: GtField) => p.entity === g.entity || g.alt.includes(p.entity);
const lenientOk = (p: Pred, g: GtField) => strictOk(p, g) || CATALOG[p.entity].category === CATALOG[g.entity].category;

/**
 * Shared scope (frozen before the held-out run): the three types legacy A targets.
 * Ground truth: EMAIL_ADDRESS, PHONE_NUMBER and full calendar dates (DATE_OF_BIRTH,
 * MEDICAL_APPOINTMENT_DATE). Card expiry (MM/YY) is not a calendar date and is excluded.
 * Predictions of both methods are mapped to the same classes; all others are out of scope.
 */
type SharedClass = 'email' | 'phone' | 'date';
const SHARED_GT: Partial<Record<EntityType, SharedClass>> = { EMAIL_ADDRESS: 'email', PHONE_NUMBER: 'phone', DATE_OF_BIRTH: 'date', MEDICAL_APPOINTMENT_DATE: 'date' };
function sharedClassOfPred(e: EntityType): SharedClass | null {
  if (e === 'EMAIL_ADDRESS') return 'email';
  if (e === 'PHONE_NUMBER' || e === 'FAX_NUMBER') return 'phone';
  if (e === 'DATE' || e === 'DATE_OF_BIRTH' || (e.endsWith('_DATE') && e !== 'CARD_EXPIRATION_DATE')) return 'date';
  return null;
}
function sharedView(page: GtPage, preds: Pred[]): { page: GtPage; preds: Pred[] } {
  const fields = page.fields.filter((f) => SHARED_GT[f.entity]).map((f) => ({ ...f, alt: [] as EntityType[] }));
  return { page: { ...page, fields }, preds: preds.filter((p) => sharedClassOfPred(p.entity)) };
}
const sharedOk = (p: Pred, g: GtField) => sharedClassOfPred(p.entity) === SHARED_GT[g.entity];

interface PageEval {
  page: GtPage;
  tp: { g: GtField; p: Pred; cov: number }[];
  fn: GtField[];
  fp: Pred[];
  lenientTp: number;
  lenientFp: number;
}

/** Greedy one-to-one matching, best coverage first. Predictions overlapping an already matched field of the same type are duplicates (FP). */
function evaluate(page: GtPage, preds: Pred[], ok: (p: Pred, g: GtField) => boolean) {
  const pairs: { gi: number; pi: number; cov: number }[] = [];
  page.fields.forEach((g, gi) => preds.forEach((p, pi) => locMatch(p, g) && ok(p, g) && pairs.push({ gi, pi, cov: coverage(p, g) })));
  pairs.sort((a, b) => b.cov - a.cov);
  const gUsed = new Set<number>();
  const pUsed = new Set<number>();
  const tp: PageEval['tp'] = [];
  for (const x of pairs) {
    if (gUsed.has(x.gi) || pUsed.has(x.pi)) continue;
    gUsed.add(x.gi);
    pUsed.add(x.pi);
    tp.push({ g: page.fields[x.gi]!, p: preds[x.pi]!, cov: x.cov });
  }
  return { tp, fn: page.fields.filter((_, i) => !gUsed.has(i)), fp: preds.filter((_, i) => !pUsed.has(i)) };
}

function predsFor(method: Method, ocr: OcrPageResult, engine: ReturnType<typeof createEngine>): { preds: Pred[]; ms: number } {
  const t0 = performance.now();
  if (method === 'A') {
    const c = legacyDetect(ocr);
    const ms = performance.now() - t0;
    return { ms, preds: c.map((x) => ({ entity: LEGACY[x.category]!, box: [x.pixelBox.x0, x.pixelBox.y0, x.pixelBox.x1, x.pixelBox.y1], selected: true })) };
  }
  const a = analyzeOcrPage(engine, ocr);
  const cands = applyProfile(a.analyzed, PROFILES.general);
  const ms = performance.now() - t0;
  const all = cands.map((x) => ({ entity: x.entityType, box: [x.pixelBox.x0, x.pixelBox.y0, x.pixelBox.x1, x.pixelBox.y1] as [number, number, number, number], selected: x.defaultSelected, listed: x.confidence !== 'low' }));
  return { ms, preds: method === 'B-any' ? all : method === 'B-listed' ? all.filter((x) => x.listed) : all.filter((x) => x.selected) };
}

interface Counts { tp: number; fp: number; fn: number }
const prf = (c: Counts) => {
  const p = c.tp + c.fp ? c.tp / (c.tp + c.fp) : null;
  const r = c.tp + c.fn ? c.tp / (c.tp + c.fn) : null;
  const f1 = p !== null && r !== null && p + r > 0 ? (2 * p * r) / (p + r) : p === 0 || r === 0 ? 0 : null;
  return { precision: p, recall: r, f1 };
};
const add = (m: Map<string, Counts>, k: string, d: Partial<Counts>) => {
  const c = m.get(k) ?? { tp: 0, fp: 0, fn: 0 };
  c.tp += d.tp ?? 0;
  c.fp += d.fp ?? 0;
  c.fn += d.fn ?? 0;
  m.set(k, c);
};
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : null;
};
const pct = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]! : null;
};
const r3 = (x: number | null) => (x === null ? null : Math.round(x * 1000) / 1000);

interface Slice { split: string; condition: string }
function aggregate(evals: PageEval[], method: Method) {
  const byEntity = new Map<string, Counts>();
  const byCategory = new Map<string, Counts>();
  const byGroup = new Map<string, Counts>();
  const micro: Counts = { tp: 0, fp: 0, fn: 0 };
  const lenient: Counts = { tp: 0, fp: 0, fn: 0 };
  const covs: number[] = [];
  let negFp = 0;
  let negPages = 0;
  const gtEntities = new Set<string>();
  for (const e of evals) {
    for (const t of e.tp) {
      add(byEntity, t.g.entity, { tp: 1 });
      add(byCategory, CATALOG[t.g.entity].category, { tp: 1 });
      add(byGroup, t.g.group, { tp: 1 });
      covs.push(t.cov);
      gtEntities.add(t.g.entity);
    }
    for (const g of e.fn) {
      add(byEntity, g.entity, { fn: 1 });
      add(byCategory, CATALOG[g.entity].category, { fn: 1 });
      add(byGroup, g.group, { fn: 1 });
      gtEntities.add(g.entity);
    }
    for (const p of e.fp) {
      add(byEntity, p.entity, { fp: 1 });
      add(byCategory, CATALOG[p.entity].category, { fp: 1 });
      // Attribute a false positive to the gate group of its predicted type (a G1 type predicted wrongly lowers G1 precision).
      add(byGroup, GROUP_OF_TYPE[p.entity] ?? 'R', { fp: 1 });
    }
    micro.tp += e.tp.length;
    micro.fp += e.fp.length;
    micro.fn += e.fn.length;
    lenient.tp += e.lenientTp;
    lenient.fp += e.lenientFp;
    lenient.fn += e.page.fields.length - e.lenientTp;
    if (e.page.negative) {
      negPages++;
      negFp += e.fp.length;
    }
  }
  const entityRows = [...byEntity.entries()].map(([entity, c]) => ({ entity, ...c, ...prf(c), inGroundTruth: gtEntities.has(entity) }));
  const macroF1s = entityRows.filter((r) => r.inGroundTruth && r.f1 !== null).map((r) => r.f1!);
  return {
    method,
    pages: evals.length,
    micro: { ...micro, ...prf(micro) },
    macroF1: macroF1s.length ? macroF1s.reduce((a, b) => a + b, 0) / macroF1s.length : null,
    lenient: { ...lenient, ...prf(lenient) },
    fpPerPage: evals.length ? micro.fp / evals.length : null,
    negativePages: negPages,
    fpPerNegativePage: negPages ? negFp / negPages : null,
    coverage: { matched: covs.length, atLeast90: covs.filter((c) => c >= 0.9).length, share: covs.length ? covs.filter((c) => c >= 0.9).length / covs.length : null, median: median(covs) },
    byEntity: entityRows.sort((a, b) => a.entity.localeCompare(b.entity)),
    byCategory: [...byCategory.entries()].map(([category, c]) => ({ category, ...c, ...prf(c) })).sort((a, b) => a.category.localeCompare(b.category)),
    byGroup: Object.fromEntries([...byGroup.entries()].map(([g, c]) => [g, { ...c, ...prf(c) }])),
  };
}

/** Gate group of each entity type, derived from the ground truth annotations. */
const GROUP_OF_TYPE: Partial<Record<string, string>> = {};

describe.skipIf(!manifest)('detection benchmark (synthetic corpus, real OCR)', () => {
  const pages = (manifest?.pages ?? []).filter((p) => SPLIT === 'all' || p.split === SPLIT);
  const ocrs = new Map<string, { ocr: OcrPageResult; ocrMs: number }>();
  const evals = new Map<Method, PageEval[]>(METHODS.map((m) => [m, []]));
  const sharedEvals = new Map<Method, { page: GtPage; tp: number; fp: number; fn: number; byClass: Record<string, Counts> }[]>(METHODS.map((m) => [m, []]));
  const raw: unknown[] = [];
  const timings = new Map<Method, { id: string; split: string; condition: string; ms: number }[]>(METHODS.map((m) => [m, []]));
  const profileMs: number[] = [];

  beforeAll(async () => {
    for (const p of manifest?.pages ?? []) for (const f of p.fields) if (f.group !== 'R') GROUP_OF_TYPE[f.entity] ??= f.group;
    for (const p of pages) ocrs.set(p.id, await ocrPage(p));
  }, 1_800_000);
  afterAll(async () => {
    await worker?.terminate();
  });

  it('evaluates Method A and Method B on identical OCR output', () => {
    const engine = createEngine();
    // Warm-up (JIT, regex compilation) on one page, excluded from timings.
    const warm = ocrs.values().next().value;
    if (warm) for (const m of METHODS) predsFor(m, warm.ocr, engine);
    for (const p of pages) {
      const { ocr } = ocrs.get(p.id)!;
      for (const m of METHODS) {
        const { preds, ms } = predsFor(m, ocr, engine);
        const strict = evaluate(p, preds, strictOk);
        const len = evaluate(p, preds, lenientOk);
        evals.get(m)!.push({ page: p, ...strict, lenientTp: len.tp.length, lenientFp: len.fp.length });
        const sv = sharedView(p, preds);
        const sh = evaluate(sv.page, sv.preds, sharedOk);
        const byClass: Record<string, Counts> = {};
        const bump = (k: string, d: Partial<Counts>) => {
          const c = (byClass[k] ??= { tp: 0, fp: 0, fn: 0 });
          c.tp += d.tp ?? 0;
          c.fp += d.fp ?? 0;
          c.fn += d.fn ?? 0;
        };
        for (const t of sh.tp) bump(SHARED_GT[t.g.entity]!, { tp: 1 });
        for (const g of sh.fn) bump(SHARED_GT[g.entity]!, { fn: 1 });
        for (const x of sh.fp) bump(sharedClassOfPred(x.entity)!, { fp: 1 });
        sharedEvals.get(m)!.push({ page: p, tp: sh.tp.length, fp: sh.fp.length, fn: sh.fn.length, byClass });
        const gi = (g: GtField) => p.fields.indexOf(g);
        raw.push({
          page: p.id, split: p.split, template: p.template, condition: p.condition, negative: p.negative, method: m, ms: r3(ms),
          predictions: preds.map((x) => ({ entity: x.entity, box: x.box.map(Math.round), selected: x.selected })),
          strict: { tp: strict.tp.map((t) => ({ gt: gi(t.g), entity: t.g.entity, pred: preds.indexOf(t.p), coverage: r3(t.cov) })), fn: strict.fn.map((g) => ({ gt: gi(g), entity: g.entity })), fp: strict.fp.map((x) => preds.indexOf(x)) },
          shared: { tp: sh.tp.length, fp: sh.fp.length, fn: sh.fn.length },
        });
        timings.get(m)!.push({ id: p.id, split: p.split, condition: p.condition, ms });
      }
      // Profile change cost: re-applying a profile to the already analysed candidates (no OCR, no recognizers).
      const analyzed = analyzeOcrPage(engine, ocr).analyzed;
      const t0 = performance.now();
      for (const prof of Object.values(PROFILES)) applyProfile(analyzed, prof);
      profileMs.push((performance.now() - t0) / Object.values(PROFILES).length);
    }
    expect(evals.get('A')!.length).toBe(pages.length);
    if (process.env.BENCH_DEBUG === '1') {
      // Error listing for the development split only: types and templates, never values.
      for (const e of evals.get('B-listed')!.filter((x) => x.page.split === 'dev')) {
        const { ocr } = ocrs.get(e.page.id)!;
        const all = predsFor('B-any', ocr, engine).preds;
        for (const g of e.fn) console.info('FN', e.page.id, g.entity, '| at location:', all.filter((p) => locMatch(p, g)).map((p) => p.entity).join(',') || '-', '| overlapping:', all.filter((p) => inter(p.box, g.bbox) > 0).map((p) => `${p.entity}(${coverage(p, g).toFixed(2)})`).join(','));
        for (const p of e.fp) console.info('FP', e.page.id, p.entity, '| fields here:', e.page.fields.filter((g) => inter(p.box, g.bbox) > 0).map((g) => g.entity).join(',') || '-');
      }
    }
  });

  it('reports results (no detected values in the output)', () => {
    const slices: Slice[] = [];
    for (const split of SPLIT === 'all' ? ['dev', 'heldout'] : [SPLIT]) for (const condition of ['clean', 'degraded']) slices.push({ split, condition });
    const summary: Record<string, unknown> = {};
    const entityCsv = ['split,condition,method,entity,category,in_ground_truth,tp,fp,fn,precision,recall,f1'];
    const categoryCsv = ['split,condition,method,category,tp,fp,fn,precision,recall,f1'];
    const perf = ['split,condition,method,pages,median_ms,p95_ms,max_ms'];
    for (const s of slices) {
      const key = `${s.split}/${s.condition}`;
      summary[key] = {};
      for (const m of METHODS) {
        const ev = evals.get(m)!.filter((e) => e.page.split === s.split && e.page.condition === s.condition);
        const agg = aggregate(ev, m);
        (summary[key] as Record<string, unknown>)[m] = agg;
        for (const r of agg.byEntity) entityCsv.push([s.split, s.condition, m, r.entity, CATALOG[r.entity as EntityType].category, r.inGroundTruth, r.tp, r.fp, r.fn, r3(r.precision), r3(r.recall), r3(r.f1)].join(','));
        for (const r of agg.byCategory) categoryCsv.push([s.split, s.condition, m, r.category, r.tp, r.fp, r.fn, r3(r.precision), r3(r.recall), r3(r.f1)].join(','));
        const ms = timings.get(m)!.filter((t) => t.split === s.split && t.condition === s.condition).map((t) => t.ms);
        perf.push([s.split, s.condition, m, ms.length, r3(median(ms)), r3(pct(ms, 0.95)), r3(Math.max(...ms))].join(','));
      }
    }
    const ocrMs = [...ocrs.values()].map((o) => o.ocrMs);
    perf.push(['all', 'all', 'OCR (tesseract.js, Node, eng best_int)', ocrMs.length, r3(median(ocrMs)), r3(pct(ocrMs, 0.95)), r3(Math.max(...ocrMs))].join(','));
    perf.push(['all', 'all', 'profile change (applyProfile only)', profileMs.length, r3(median(profileMs)), r3(pct(profileMs, 0.95)), r3(Math.max(...profileMs))].join(','));

    // Gates (§7): held-out, clean, Method B.
    const gateKey = SPLIT === 'all' ? 'heldout/clean' : `${SPLIT}/clean`;
    const g = summary[gateKey] as Record<Method, ReturnType<typeof aggregate>>;
    const bAll = g['B-listed'];
    const bSel = g['B-selected'];
    const detMs = timings.get('B-listed')!.filter((t) => `${t.split}/${t.condition}` === gateKey).map((t) => t.ms);
    const grp = (k: string) => bAll.byGroup[k] ?? { tp: 0, fp: 0, fn: 0, precision: null, recall: null, f1: null };
    const pass = (p: number | null, r: number | null, t: number) => p !== null && r !== null && p >= t && r >= t;
    const gates = {
      evaluatedOn: gateKey,
      G1: { ...grp('G1'), target: 'P ≥ 0.95 and R ≥ 0.95', pass: pass(grp('G1').precision, grp('G1').recall, 0.95) },
      G2: { ...grp('G2'), target: 'P ≥ 0.90 and R ≥ 0.90', pass: pass(grp('G2').precision, grp('G2').recall, 0.9) },
      G3: { ...grp('G3'), target: 'reported; "supported" only if F1 ≥ 0.85', pass: (grp('G3').f1 ?? 0) >= 0.85 },
      G4: { ...bAll.coverage, target: '≥ 0.95 of matched TPs cover ≥ 90 % of the field', pass: (bAll.coverage.share ?? 0) >= 0.95 },
      G5: { fpPerNegativePage: bSel.fpPerNegativePage, negativePages: bSel.negativePages, target: '≤ 0.5 selected-by-default FPs per negative page', pass: (bSel.fpPerNegativePage ?? 99) <= 0.5 },
      G7: { medianDetectionMs: median(detMs), target: '≤ 50 ms per page (median), Node', pass: (median(detMs) ?? 999) <= 50 },
    };
    const env = { cpu: cpus()[0]?.model, cores: cpus().length, memGiB: Math.round(totalmem() / 2 ** 30), os: `${osType()} ${release()}`, node: process.version };
    const out = { generated: new Date().toISOString().slice(0, 10), split: SPLIT, corpus: { pages: pages.length, fields: pages.reduce((n, p) => n + p.fields.length, 0) }, environment: env, matching: 'strict type (or annotated alternative); location: ≥50% of prediction on field and ≥30% of field covered; one-to-one', gates, results: summary };

    // Safety: the serialised output must not contain any ground-truth value.
    const json = JSON.stringify(out);
    for (const p of pages) for (const f of p.fields) for (const part of f.text.split(/\s+/)) if (part.length >= 6) expect(json.includes(part), 'value leaked into results').toBe(false);

    // Shared-scope comparison (A's three types, class matching on both sides).
    const sharedCsv = ['split,condition,method,class,tp,fp,fn,precision,recall,f1'];
    const sharedSummary: Record<string, unknown> = {};
    for (const s of slices) {
      for (const m of METHODS) {
        const ev = sharedEvals.get(m)!.filter((e) => e.page.split === s.split && e.page.condition === s.condition);
        const tot: Counts = { tp: 0, fp: 0, fn: 0 };
        const cls: Record<string, Counts> = {};
        for (const e of ev) {
          tot.tp += e.tp;
          tot.fp += e.fp;
          tot.fn += e.fn;
          for (const [k, c] of Object.entries(e.byClass)) {
            const t = (cls[k] ??= { tp: 0, fp: 0, fn: 0 });
            t.tp += c.tp;
            t.fp += c.fp;
            t.fn += c.fn;
          }
        }
        const classRows = Object.entries(cls).sort().map(([k, c]) => ({ class: k, ...c, ...prf(c) }));
        const macro = classRows.filter((r) => r.tp + r.fn > 0 && r.f1 !== null);
        sharedSummary[`${s.split}/${s.condition}/${m}`] = { micro: { ...tot, ...prf(tot) }, macroF1: macro.length ? macro.reduce((a, r) => a + r.f1!, 0) / macro.length : null, byClass: classRows };
        sharedCsv.push([s.split, s.condition, m, 'ALL(micro)', tot.tp, tot.fp, tot.fn, ...Object.values(prf(tot)).map(r3)].join(','));
        for (const r of classRows) sharedCsv.push([s.split, s.condition, m, r.class, r.tp, r.fp, r.fn, r3(r.precision), r3(r.recall), r3(r.f1)].join(','));
      }
    }
    // Per document type (template) and condition, strict full scope.
    const tplCsv = ['split,condition,template,method,pages,tp,fp,fn,precision,recall,f1'];
    for (const m of METHODS) {
      const groups = new Map<string, PageEval[]>();
      for (const e of evals.get(m)!) {
        const k = `${e.page.split},${e.page.condition},${e.page.template}`;
        groups.set(k, [...(groups.get(k) ?? []), e]);
      }
      for (const [k, ev] of [...groups.entries()].sort()) {
        const c = ev.reduce((a, e) => ({ tp: a.tp + e.tp.length, fp: a.fp + e.fp.length, fn: a.fn + e.fn.length }), { tp: 0, fp: 0, fn: 0 });
        const [sp, co, tp] = k.split(',');
        tplCsv.push([sp, co, tp, m, ev.length, c.tp, c.fp, c.fn, ...Object.values(prf(c)).map(r3)].join(','));
      }
    }
    const rawJson = JSON.stringify(raw);
    for (const p of pages) for (const f of p.fields) for (const part of f.text.split(/\s+/)) if (part.length >= 6) expect(rawJson.includes(part), 'value leaked into raw output').toBe(false);

    console.info(JSON.stringify({ gates, A: g.A.micro, Bany: g['B-any'].micro, Blisted: bAll.micro, Bsel: bSel.micro }, null, 1));
    if (WRITE) {
      mkdirSync(RESULTS, { recursive: true });
      writeFileSync(join(RESULTS, 'benchmark-shared-scope.json'), `${JSON.stringify({ definition: 'GT: EMAIL_ADDRESS, PHONE_NUMBER, DATE_OF_BIRTH, MEDICAL_APPOINTMENT_DATE; predictions mapped to email/phone/date classes (CARD_EXPIRATION_DATE excluded); same location rule, one-to-one', results: sharedSummary }, null, 2)}\n`);
      writeFileSync(join(RESULTS, 'benchmark-shared-scope.csv'), `${sharedCsv.join('\n')}\n`);
      writeFileSync(join(RESULTS, 'benchmark-by-template.csv'), `${tplCsv.join('\n')}\n`);
      writeFileSync(join(RESULTS, 'benchmark-raw-pages.json'), `${rawJson}\n`);
    }
    if (WRITE) {
      mkdirSync(RESULTS, { recursive: true });
      writeFileSync(join(RESULTS, 'benchmark-summary.json'), `${JSON.stringify(out, null, 2)}\n`);
      writeFileSync(join(RESULTS, 'benchmark-by-entity.csv'), `${entityCsv.join('\n')}\n`);
      writeFileSync(join(RESULTS, 'benchmark-by-category.csv'), `${categoryCsv.join('\n')}\n`);
      writeFileSync(join(RESULTS, 'performance-results.csv'), `${perf.join('\n')}\n`);
      const lang = ['split,condition,method,language,tp,fp,fn,precision,recall,f1'];
      for (const s of slices) for (const m of METHODS) {
        const a = (summary[`${s.split}/${s.condition}`] as Record<Method, ReturnType<typeof aggregate>>)[m].micro;
        lang.push([s.split, s.condition, m, 'en (labels incl. some PL/DE names)', a.tp, a.fp, a.fn, r3(a.precision), r3(a.recall), r3(a.f1)].join(','));
      }
      writeFileSync(join(RESULTS, 'benchmark-by-language.csv'), `${lang.join('\n')}\n`);
    }
  });
});
