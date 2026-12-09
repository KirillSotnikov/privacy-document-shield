/**
 * Value extraction for label–value pairs: given the text that follows a label,
 * return the [start, end) range of the value or null if it does not look like
 * a value of that kind. Conservative by design: a rejected value produces no
 * finding.
 */
import type { LabelEntry } from '../dictionaries/labels';
import { repairDigits } from '../text/normalize';
import { isCalendarDate } from '../validators';

export interface ValueRange {
  start: number;
  end: number;
  /** Digits after OCR confusable repair (digits/code kinds). */
  digits?: string;
  repaired?: boolean;
}

const HONORIFIC = /^(?:mr|mrs|ms|miss|mx|dr|prof|sir|pan|pani|herr|frau)\.?$/i;
const NAME_STOP = new Set(['n/a', 'na', 'none', 'same', 'see', 'yes', 'no', 'unknown', 'tbd', 'self', 'other', 'and', 'the', 'of', 'for', 'to']);

/** Leading tokens of `text`, with their offsets. */
function tokensOf(text: string): { t: string; s: number; e: number }[] {
  const out: { t: string; s: number; e: number }[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) && out.length < 64) out.push({ t: m[0], s: m.index, e: m.index + m[0].length });
  return out;
}

const trimEnd = (text: string, start: number, end: number) => {
  while (end > start && /[\s,;.)\]}'"]/.test(text[end - 1]!)) end--;
  return end;
};

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_AT_START = new RegExp(
  `^(?:(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})|(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4})|${MONTH}\\.?\\s+\\d{1,2},?\\s+\\d{4}|\\d{1,2}\\s+${MONTH}\\.?,?\\s+\\d{4}|(\\d{1,2})[./](\\d{1,2})[./](\\d{2}))(?![\\d])`,
  'i',
);

export function dateAtStart(text: string): number | null {
  const m = DATE_AT_START.exec(text);
  if (!m) return null;
  if (m[1]) return isCalendarDate(+m[1], +m[2]!, +m[3]!, 1800, 2199) ? m[0].length : null;
  if (m[6]) {
    const a = +m[4]!, b = +m[5]!, y = +m[6];
    return isCalendarDate(y, a, b, 1800, 2199) || isCalendarDate(y, b, a, 1800, 2199) ? m[0].length : null;
  }
  if (m[9]) {
    const a = +m[7]!, b = +m[8]!;
    return (a >= 1 && a <= 31 && b >= 1 && b <= 31) && (a <= 12 || b <= 12) ? m[0].length : null;
  }
  return m[0].length;
}

const MONEY_RE =
  /^(?:(?:[$€£¥₴]|usd|eur|gbp|pln|uah|cad|chf|zł)\s?)?\d{1,3}(?:[,.\s']\d{3})*(?:[.,]\d{1,2})?(?:\s?(?:[$€£₴]|usd|eur|gbp|pln|uah|cad|chf|zł|k))?(?:\s*(?:\/|per|a)\s*(?:year|yr|annum|month|mo|week|wk|hour|hr|h))?/i;

export function extractValue(entry: LabelEntry, text: string): ValueRange | null {
  const raw = text.slice(0, 400);
  const toks = tokensOf(raw);
  if (!toks.length) return null;
  const first = toks[0]!;
  switch (entry.kind) {
    case 'name': {
      const kept: typeof toks = [];
      const nameToks = HONORIFIC.test(toks[0]!.t) ? toks.slice(1) : toks;
      for (const tk of nameToks.slice(0, 5)) {
        const w = tk.t.replace(/[,;]$/, '');
        if (NAME_STOP.has(w.toLowerCase())) break;
        if (!/^\p{Lu}[\p{L}'’.-]*$/u.test(w) || /\d/.test(w)) break;
        kept.push(tk);
      }
      if (!kept.length) return null;
      // A single capitalised token is accepted only for explicit first/last-name style labels.
      if (kept.length === 1 && !['FIRST_NAME', 'LAST_NAME', 'MIDDLE_NAME', 'MAIDEN_NAME', 'ALIAS'].includes(entry.entity ?? '')) {
        if (kept[0]!.t.length < 2) return null;
      }
      return { start: kept[0]!.s, end: trimEnd(raw, kept[0]!.s, kept[kept.length - 1]!.e) };
    }
    case 'date': {
      const len = dateAtStart(raw.slice(first.s));
      return len ? { start: first.s, end: first.s + len } : null;
    }
    case 'address': {
      const end = trimEnd(raw, first.s, Math.min(raw.length, 90));
      const v = raw.slice(first.s, end);
      if (v.length < 5 || toks.length < 2) return null;
      if (!/\d/.test(v) && !/\b(street|st|road|rd|avenue|ave|lane|ln|drive|dr|blvd|ul|ulica|al|strasse|str|вул|apt|suite)\b/i.test(v)) return null;
      return { start: first.s, end };
    }
    case 'short-text':
    case 'free-text': {
      const maxLen = entry.kind === 'short-text' ? 40 : 90;
      const maxTok = entry.kind === 'short-text' ? 5 : 14;
      const kept = toks.slice(0, maxTok);
      const end = trimEnd(raw, first.s, Math.min(kept[kept.length - 1]!.e, first.s + maxLen));
      const v = raw.slice(first.s, end);
      if (!/\p{L}/u.test(v) || v.length < 1) return null;
      if (entry.kind === 'short-text' && /^\d+$/.test(v)) return null;
      return { start: first.s, end };
    }
    case 'id':
    case 'plate':
    case 'postal': {
      const kept: typeof toks = [];
      let digits = 0;
      for (const tk of toks.slice(0, 4)) {
        const w = tk.t.replace(/[,;)]$/, '');
        if (!/^[A-Za-z0-9#\-/.<]+$/.test(w)) break;
        const d = (w.match(/\d/g) ?? []).length;
        if (kept.length > 0 && d === 0 && !/^[A-Z]{1,4}$/.test(w)) break;
        digits += d;
        kept.push(tk);
      }
      if (!kept.length) return null;
      const s = kept[0]!.s;
      const e = trimEnd(raw, s, kept[kept.length - 1]!.e);
      const v = raw.slice(s, e).replace(/^#/, '');
      const compact = v.replace(/[\s\-/.]/g, '');
      const minDigits = entry.kind === 'plate' ? 1 : entry.kind === 'postal' ? 2 : 2;
      if (digits < minDigits || compact.length < (entry.min ?? (entry.kind === 'plate' ? 4 : 3))) return null;
      if (entry.max && compact.length > entry.max) return null;
      return { start: s + (v !== raw.slice(s, e) ? 1 : 0), end: e };
    }
    case 'digits':
    case 'code': {
      const kept: typeof toks = [];
      for (const tk of toks.slice(0, 6)) {
        const rep = repairDigits(tk.t.replace(/[,;)]$/, ''));
        if (!rep || !/^[\d\s\-./]+$/.test(rep.text)) break;
        kept.push(tk);
      }
      if (!kept.length) return null;
      const s = kept[0]!.s;
      const e = trimEnd(raw, s, kept[kept.length - 1]!.e);
      const rep = repairDigits(raw.slice(s, e))!;
      const d = rep.text.replace(/\D/g, '');
      const min = entry.min ?? (entry.kind === 'code' ? 3 : 4);
      const max = entry.max ?? (entry.kind === 'code' ? 8 : 20);
      if (d.length < min || d.length > max) return null;
      return { start: s, end: e, digits: d, repaired: rep.repaired };
    }
    case 'number': {
      const m = /^\d{1,4}(?:[.,]\d{1,2})?/.exec(raw.slice(first.s));
      if (!m) return null;
      const n = parseFloat(m[0].replace(',', '.'));
      if ((entry.min !== undefined && n < entry.min) || (entry.max !== undefined && n > entry.max)) return null;
      return { start: first.s, end: first.s + m[0].length };
    }
    case 'money': {
      const m = MONEY_RE.exec(raw.slice(first.s));
      if (!m || !/\d/.test(m[0])) return null;
      return { start: first.s, end: trimEnd(raw, first.s, first.s + m[0].length) };
    }
    case 'secret': {
      const w = first.t.replace(/^["'`]|["'`,;]$/g, '');
      if (w.length < 4 || /^(?:\*+|•+|x+|n\/a|none|null|required|optional|hidden|redacted|<[^>]*>)$/i.test(w)) return null;
      const s = first.s + (first.t.startsWith('"') || first.t.startsWith("'") || first.t.startsWith('`') ? 1 : 0);
      return { start: s, end: s + w.length };
    }
    case 'phone': {
      const m = /^\+?\(?\d[\d\s().-]{5,20}\d/.exec(raw.slice(first.s));
      if (!m) return null;
      const d = m[0].replace(/\D/g, '');
      return d.length >= 7 && d.length <= 15 ? { start: first.s, end: first.s + m[0].length } : null;
    }
    case 'url': {
      const m = /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,24}(?:\/[^\s]*)?/i.exec(first.t);
      return m ? { start: first.s, end: first.s + m[0].length } : null;
    }
    case 'handle': {
      const m = /^@?[A-Za-z0-9][A-Za-z0-9._-]{1,39}/.exec(first.t);
      if (!m || /^(?:n\/a|none|null)$/i.test(m[0])) return null;
      return { start: first.s, end: first.s + m[0].length };
    }
    case 'blood': {
      const m = /^(?:AB|A|B|O|0)\s?(?:\+|-|pos(?:itive)?|neg(?:ative)?|rh\s?[+-]|rh(?:d)?\s?(?:pos|neg)\w*)?(?![\p{L}])/iu.exec(raw.slice(first.s));
      return m ? { start: first.s, end: first.s + m[0].trimEnd().length } : null;
    }
    case 'expiry': {
      const m = /^(?:0[1-9]|1[0-2])\s?[/-]\s?(?:\d{4}|\d{2})(?!\d)/.exec(raw.slice(first.s));
      return m ? { start: first.s, end: first.s + m[0].length } : null;
    }
    case 'booking': {
      const m = /^[A-Z0-9]{5,8}$/.exec(first.t.replace(/[,;.]$/, ''));
      return m && /[A-Z]/.test(m[0]) ? { start: first.s, end: first.s + m[0].length } : null;
    }
    case 'icd': {
      const w = first.t.replace(/[,;)]$/, '');
      return /^[A-TV-Z]\d[0-9AB](?:\.[0-9A-TV-Z]{1,4})?$/.test(w) ? { start: first.s, end: first.s + w.length } : null;
    }
    case 'dose': {
      const m = /^\d+(?:[.,]\d+)?\s?(?:mg|mcg|µg|g|ml|units?|iu|%)(?:\s+[\p{L}\d ,/-]{0,30})?/iu.exec(raw.slice(first.s));
      return m ? { start: first.s, end: trimEnd(raw, first.s, first.s + m[0].length) } : null;
    }
    case 'words': {
      const words = toks.filter((t) => /^[a-z]{3,8}$/.test(t.t));
      if (words.length < 3 || words.length !== toks.length) return null;
      return { start: first.s, end: toks[toks.length - 1]!.e };
    }
  }
}
