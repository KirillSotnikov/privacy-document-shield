/**
 * Text model for detection, built from OCR words (or native PDF text tokens).
 *
 *  token → line (OCR line) → row (lines that overlap vertically, sorted by x)
 *        → cell (row segment split at large horizontal gaps, e.g. form columns)
 *
 * Each cell has a text string (tokens joined by one space) and per-token
 * [start,end) offsets, so any character range maps back to tokens and pixel
 * geometry. Normalisation happens per token and never changes the original
 * page; it only affects what recognizers see.
 */
import type { OcrPageResult, PixelBox } from '../../../types/contracts';
import type { TextSource } from '../types';
import { normalizeToken } from './normalize';

export interface Token {
  id: string;
  /** Normalised text (NFKC, unified dashes/quotes/spaces). */
  text: string;
  bbox: PixelBox;
  conf: number;
}

export interface Cell {
  row: number;
  index: number;
  tokens: Token[];
  text: string;
  starts: number[];
  ends: number[];
  bbox: PixelBox;
}

export interface Row {
  index: number;
  cells: Cell[];
  tokens: Token[];
  bbox: PixelBox;
  height: number;
}

export interface TextPage {
  pageIndex: number;
  widthPx: number;
  heightPx: number;
  source: TextSource;
  rows: Row[];
  tokenCount: number;
  medianHeight: number;
  /** Lower-cased page text (rows joined), for page-level hints. Capped. */
  pageText: string;
}

/** Hard caps against hostile inputs (detection only; OCR already bounds pages). */
export const MAX_TOKENS_PER_PAGE = 20_000;
export const MAX_TOKEN_LENGTH = 512;
const MAX_PAGE_TEXT = 200_000;

const union = (boxes: PixelBox[]): PixelBox => ({
  x0: Math.min(...boxes.map((b) => b.x0)),
  y0: Math.min(...boxes.map((b) => b.y0)),
  x1: Math.max(...boxes.map((b) => b.x1)),
  y1: Math.max(...boxes.map((b) => b.y1)),
});

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

function makeCell(row: number, index: number, tokens: Token[]): Cell {
  let text = '';
  const starts: number[] = [];
  const ends: number[] = [];
  for (const t of tokens) {
    if (text.length) text += ' ';
    starts.push(text.length);
    text += t.text;
    ends.push(text.length);
  }
  return { row, index, tokens, text, starts, ends, bbox: union(tokens.map((t) => t.bbox)) };
}

/**
 * Build a TextPage from an OCR page result. Lines whose vertical extents
 * overlap by ≥ 50 % of the smaller height (and do not overlap horizontally)
 * form one row. A horizontal gap larger than `gapFactor` × row height starts a
 * new cell.
 */
export function buildTextPage(page: OcrPageResult, source: TextSource = 'ocr', gapFactor = 1.6): TextPage {
  const byId = new Map(page.words.map((w) => [w.id, w]));
  type L = { tokens: Token[]; bbox: PixelBox };
  const lines: L[] = [];
  let total = 0;
  for (const line of page.lines) {
    const tokens: Token[] = [];
    for (const id of line.wordIds) {
      const w = byId.get(id);
      if (!w || total >= MAX_TOKENS_PER_PAGE) continue;
      const text = normalizeToken(w.text.slice(0, MAX_TOKEN_LENGTH));
      if (!text) continue;
      tokens.push({ id: w.id, text, bbox: w.bbox, conf: w.confidence });
      total++;
    }
    if (tokens.length) lines.push({ tokens, bbox: union(tokens.map((t) => t.bbox)) });
  }
  lines.sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);

  // Group lines into rows.
  const groups: L[][] = [];
  for (const l of lines) {
    const h = l.bbox.y1 - l.bbox.y0;
    const g = groups.find((grp) => {
      const gb = union(grp.map((x) => x.bbox));
      const gh = gb.y1 - gb.y0;
      const ov = Math.min(gb.y1, l.bbox.y1) - Math.max(gb.y0, l.bbox.y0);
      const noHorizontalOverlap = grp.every((x) => x.bbox.x1 <= l.bbox.x0 || l.bbox.x1 <= x.bbox.x0);
      return ov >= 0.5 * Math.min(gh, h) && noHorizontalOverlap;
    });
    if (g) g.push(l);
    else groups.push([l]);
  }

  const rows: Row[] = [];
  const heights: number[] = [];
  groups
    .map((g) => ({ g, bbox: union(g.map((x) => x.bbox)) }))
    .sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0)
    .forEach(({ g, bbox }, ri) => {
      const tokens = g.flatMap((x) => x.tokens).sort((a, b) => a.bbox.x0 - b.bbox.x0);
      const h = median(tokens.map((t) => t.bbox.y1 - t.bbox.y0)) || bbox.y1 - bbox.y0;
      heights.push(h);
      const cells: Cell[] = [];
      let current: Token[] = [];
      for (const t of tokens) {
        const prev = current[current.length - 1];
        if (prev && t.bbox.x0 - prev.bbox.x1 > gapFactor * h) {
          cells.push(makeCell(ri, cells.length, current));
          current = [];
        }
        current.push(t);
      }
      if (current.length) cells.push(makeCell(ri, cells.length, current));
      rows.push({ index: ri, cells, tokens, bbox, height: h });
    });

  const pageText = rows
    .map((r) => r.cells.map((c) => c.text).join('  '))
    .join('\n')
    .toLowerCase()
    .slice(0, MAX_PAGE_TEXT);

  return {
    pageIndex: page.pageIndex,
    widthPx: page.widthPx,
    heightPx: page.heightPx,
    source,
    rows,
    tokenCount: total,
    medianHeight: median(heights),
    pageText,
  };
}

/** A character range inside one cell. */
export interface Span {
  cell: Cell;
  start: number;
  end: number;
}

export interface SpanGeometry {
  box: PixelBox;
  tokens: Token[];
  /** True when the box was cut out of part of a token (proportional estimate). */
  partial: boolean;
}

/** Map a character range to pixel geometry (whole tokens, or a proportional cut for partial tokens). */
export function spanGeometry(span: Span): SpanGeometry | null {
  const { cell, start, end } = span;
  const idx: number[] = [];
  for (let i = 0; i < cell.tokens.length; i++) if (cell.starts[i]! < end && start < cell.ends[i]!) idx.push(i);
  if (!idx.length) return null;
  let partial = false;
  const boxes = idx.map((i) => {
    const t = cell.tokens[i]!;
    const s = cell.starts[i]!;
    const e = cell.ends[i]!;
    const len = e - s;
    const cutL = Math.max(0, start - s);
    const cutR = Math.max(0, e - end);
    if ((cutL === 0 && cutR === 0) || len <= 0) return t.bbox;
    partial = true;
    const w = t.bbox.x1 - t.bbox.x0;
    // Proportional estimate with a little slack (half a character) on the kept side.
    const ch = w / len;
    return {
      x0: Math.max(t.bbox.x0, Math.floor(t.bbox.x0 + cutL * ch - ch * 0.5)),
      y0: t.bbox.y0,
      x1: Math.min(t.bbox.x1, Math.ceil(t.bbox.x1 - cutR * ch + ch * 0.5)),
      y1: t.bbox.y1,
    };
  });
  return { box: union(boxes), tokens: idx.map((i) => cell.tokens[i]!), partial };
}

export function cellAbove(page: TextPage, cell: Cell, maxGapFactor = 2.5): Cell | null {
  const row = page.rows[cell.row];
  if (!row) return null;
  for (let r = cell.row - 1; r >= 0; r--) {
    const above = page.rows[r]!;
    if (row.bbox.y0 - above.bbox.y1 > maxGapFactor * row.height) return null;
    const hit = above.cells.find((c) => c.bbox.x0 < cell.bbox.x1 && cell.bbox.x0 < c.bbox.x1);
    if (hit) return hit;
  }
  return null;
}

/** Cell directly below (horizontal overlap), within a small vertical gap. */
export function cellBelow(page: TextPage, cell: Cell, maxGapFactor = 2.5): Cell | null {
  const row = page.rows[cell.row];
  if (!row) return null;
  for (let r = cell.row + 1; r < page.rows.length; r++) {
    const below = page.rows[r]!;
    if (below.bbox.y0 - row.bbox.y1 > maxGapFactor * row.height) return null;
    const hit = below.cells.find((c) => c.bbox.x0 < cell.bbox.x1 + row.height * 2 && cell.bbox.x0 - row.height < c.bbox.x1);
    if (hit) return hit;
  }
  return null;
}
