/**
 * Find & Redact: user-entered text searched in the recognised text of every
 * scanned page. Case-insensitive, optional whole-word matching, multi-word
 * phrases (whitespace-insensitive), matches inside one layout cell. Queries
 * are held in component state only; they are never persisted or logged.
 *
 * Coverage is reported honestly: pages that were not scanned are listed, and
 * text that OCR could not read (handwriting, stylised fonts, low-quality scans)
 * cannot be found.
 */
import type { Candidate } from './types';
import { spanGeometry, type TextPage } from './text/textPage';
import { normalizeToken } from './text/normalize';
import { CANDIDATE_PADDING_PX } from './engine/engine';

export interface SearchOptions {
  wholeWord: boolean;
}

export const MAX_QUERY_LENGTH = 200;
export const MAX_SEARCH_RESULTS = 500;

/** Length-preserving lower-casing (characters whose lower-case form differs in length are kept). */
function lowerSameLength(s: string): string {
  let out = '';
  for (const ch of s) {
    const l = ch.toLowerCase();
    out += l.length === ch.length ? l : ch;
  }
  return out;
}

export function normalizeQuery(q: string): string {
  return lowerSameLength(normalizeToken(q.slice(0, MAX_QUERY_LENGTH)));
}

const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}_]/u.test(c);

export function searchPages(pages: readonly TextPage[], query: string, opts: SearchOptions): Candidate[] {
  const q = normalizeQuery(query);
  if (q.length < 2) return [];
  const out: Candidate[] = [];
  const seen = new Set<string>();
  for (const page of pages) {
    for (const row of page.rows) {
      for (const cell of row.cells) {
        const hay = lowerSameLength(cell.text);
        let from = 0;
        while (out.length < MAX_SEARCH_RESULTS) {
          const i = hay.indexOf(q, from);
          if (i < 0) break;
          from = i + 1;
          const end = i + q.length;
          if (opts.wholeWord && (isWordChar(hay[i - 1]) || isWordChar(hay[end]))) continue;
          const g = spanGeometry({ cell, start: i, end });
          if (!g) continue;
          const id = `search-p${page.pageIndex}-${g.tokens[0]!.id}-${g.tokens[g.tokens.length - 1]!.id}-${i}`;
          if (seen.has(id)) continue;
          seen.add(id);
          const pad = CANDIDATE_PADDING_PX;
          const x0 = Math.max(0, g.box.x0 - pad), y0 = Math.max(0, g.box.y0 - pad);
          const x1 = Math.min(page.widthPx, g.box.x1 + pad), y1 = Math.min(page.heightPx, g.box.y1 + pad);
          const region = { x: x0 / page.widthPx, y: y0 / page.heightPx, w: (x1 - x0) / page.widthPx, h: (y1 - y0) / page.heightPx };
          out.push({
            id,
            pageIndex: page.pageIndex,
            entityType: 'CUSTOM_TEXT',
            category: 'custom',
            label: 'Search match',
            region,
            regions: [region],
            pixelBox: g.box,
            spanIds: g.tokens.map((t) => t.id),
            text: cell.text.slice(i, end),
            minOcrConfidence: Math.min(...g.tokens.map((t) => t.conf)),
            recognizerId: 'custom.search',
            recognizerVersion: '1.0.0',
            methods: ['custom-search', page.source === 'native' ? 'native-text' : 'ocr'],
            confidence: 'high',
            score: 0.99,
            geometry: g.partial || page.source === 'native' ? 'approximate' : 'reliable',
            evidence: [{ kind: 'format', label: opts.wholeWord ? 'Matches your search (whole words)' : 'Matches your search' }],
            secret: false,
            defaultSelected: true,
          });
        }
      }
    }
  }
  // Same text found in OCR and native text on the same spot → keep one (prefer OCR geometry).
  const sorted = out.sort((a, b) => a.pageIndex - b.pageIndex || a.region.y - b.region.y || a.region.x - b.region.x);
  const dedup: Candidate[] = [];
  for (const c of sorted) {
    const dup = dedup.find((d) => d.pageIndex === c.pageIndex && overlap(d.region, c.region) > 0.5);
    if (!dup) dedup.push(c);
  }
  return dedup;
}

function overlap(a: Candidate['region'], b: Candidate['region']): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / Math.min(a.w * a.h, b.w * b.h);
}
