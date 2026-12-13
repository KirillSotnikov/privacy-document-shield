/**
 * Deterministic baseline recognizers (detector variant A: patterns only).
 *
 * Supported formats (documented limits — anything else is NOT detected):
 *  - email:  local@domain.tld on one OCR line; ASCII only; no spaces inside.
 *  - phone:  formatted North American (NANP) numbers:
 *            (202) 555-0142 · 202-555-0142 · 202.555.0142 · 202 555 0142 ·
 *            optional +1 / 1 prefix. Area code and exchange must start with 2–9.
 *            Unformatted 10-digit runs are intentionally not matched.
 *  - date:   ISO YYYY-MM-DD; numeric M/D/YYYY or D/M/YYYY with "/" or "-";
 *            "May 14, 1995"; "14 May 1995". Years 1900–2099, calendar-validated
 *            (leap years included). Two-digit years are not matched.
 * Matching works on a reconstructed line string, so multi-token values such as
 * "(202) 555-0142" are found across separate OCR words.
 */
import type { BaselineCategory as CandidateCategory } from '../../types/contracts';

export interface TextMatch {
  category: CandidateCategory;
  rule: string;
  start: number;
  /** Exclusive end offset. */
  end: number;
}

export interface Recognizer {
  category: CandidateCategory;
  rule: string;
  find(text: string): TextMatch[];
}

function allMatches(re: RegExp, text: string): RegExpExecArray[] {
  const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
  return [...text.matchAll(new RegExp(re.source, flags))];
}

// ---------- email ----------
const EMAIL_RE =
  /(?<![A-Za-z0-9._%+-])[A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}(?![A-Za-z0-9-])/;

export function isPlausibleEmail(value: string): boolean {
  const at = value.indexOf('@');
  if (at <= 0 || at !== value.lastIndexOf('@')) return false;
  const local = value.slice(0, at);
  return !local.includes('..') && !local.endsWith('.') && value.length <= 254;
}

export const emailRecognizer: Recognizer = {
  category: 'email',
  rule: 'email:basic',
  find(text) {
    return allMatches(EMAIL_RE, text)
      .filter((m) => isPlausibleEmail(m[0]))
      .map((m) => ({ category: 'email', rule: this.rule, start: m.index, end: m.index + m[0].length }));
  },
};

// ---------- phone ----------
const PHONE_RE =
  /(?<![\d+])(?:\+?1[\s.-]?)?(?:\((\d{3})\)[\s.-]?|(\d{3})[\s.-])(\d{3})[\s.-](\d{4})(?!\d)/;

export const phoneRecognizer: Recognizer = {
  category: 'phone',
  rule: 'phone:nanp-formatted',
  find(text) {
    return allMatches(PHONE_RE, text)
      .filter((m) => {
        const area = m[1] ?? m[2] ?? '';
        const exchange = m[3] ?? '';
        return /^[2-9]\d\d$/.test(area) && /^[2-9]\d\d$/.test(exchange);
      })
      .map((m) => ({ category: 'phone', rule: this.rule, start: m.index, end: m.index + m[0].length }));
  },
};

// ---------- date ----------
export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2099 || month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
  return day <= days;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};
const MONTH_NAME =
  '(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const monthNumber = (name: string) => MONTHS[name.toLowerCase().slice(0, name.toLowerCase().startsWith('sept') ? 4 : 3)] ?? 0;

const ISO_DATE_RE = /(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/;
const NUMERIC_DATE_RE = /(?<![\d/-])(\d{1,2})([/-])(\d{1,2})\2(\d{4})(?![\d/-])/;
const MDY_NAME_RE = new RegExp(`(?<![A-Za-z])${MONTH_NAME}\\.?\\s+(\\d{1,2}),?\\s+(\\d{4})(?!\\d)`, 'i');
const DMY_NAME_RE = new RegExp(`(?<!\\d)(\\d{1,2})\\s+${MONTH_NAME}\\.?,?\\s+(\\d{4})(?!\\d)`, 'i');

export const dateRecognizer: Recognizer = {
  category: 'date',
  rule: 'date:calendar-valid',
  find(text) {
    const out: TextMatch[] = [];
    const push = (m: RegExpExecArray, rule: string) =>
      out.push({ category: 'date', rule, start: m.index, end: m.index + m[0].length });
    for (const m of allMatches(ISO_DATE_RE, text)) {
      if (isValidCalendarDate(+m[1]!, +m[2]!, +m[3]!)) push(m, 'date:iso');
    }
    for (const m of allMatches(NUMERIC_DATE_RE, text)) {
      const a = +m[1]!, b = +m[3]!, y = +m[4]!;
      // Accept US M/D/Y or D/M/Y: either reading must be a real calendar date.
      if (isValidCalendarDate(y, a, b) || isValidCalendarDate(y, b, a)) push(m, 'date:numeric');
    }
    for (const m of allMatches(MDY_NAME_RE, text)) {
      if (isValidCalendarDate(+m[3]!, monthNumber(m[1]!), +m[2]!)) push(m, 'date:month-name');
    }
    for (const m of allMatches(DMY_NAME_RE, text)) {
      if (isValidCalendarDate(+m[3]!, monthNumber(m[2]!), +m[1]!)) push(m, 'date:month-name');
    }
    return out;
  },
};

export const BASELINE_RECOGNIZERS: readonly Recognizer[] = [emailRecognizer, phoneRecognizer, dateRecognizer];
