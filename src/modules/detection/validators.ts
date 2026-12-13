/**
 * Format validators (pure, synchronous, bounded input). A pass is evidence of
 * structural validity only — never proof that an identifier is genuine or
 * issued. Sources for every algorithm: docs/detection/RECOGNIZER_REFERENCES.md.
 */

export const digitsOnly = (s: string) => s.replace(/\D/g, '');

/** Luhn / mod-10 (ISO/IEC 7812-1 Annex B). */
export function luhn(digits: string): boolean {
  if (!/^\d{2,32}$/.test(digits)) return false;
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

/** Issuer prefixes of major card networks (ISO/IEC 7812 IIN ranges as published by the networks). */
export function cardBrand(d: string): string | null {
  const n2 = +d.slice(0, 2);
  const n3 = +d.slice(0, 3);
  const n4 = +d.slice(0, 4);
  const n6 = +d.slice(0, 6);
  const len = d.length;
  if (d[0] === '4' && (len === 13 || len === 16 || len === 19)) return 'Visa';
  if (((n2 >= 51 && n2 <= 55) || (n4 >= 2221 && n4 <= 2720)) && len === 16) return 'Mastercard';
  if ((n2 === 34 || n2 === 37) && len === 15) return 'American Express';
  if ((n4 === 6011 || n2 === 65 || (n3 >= 644 && n3 <= 649) || (n6 >= 622126 && n6 <= 622925)) && len >= 16 && len <= 19)
    return 'Discover';
  if (n4 >= 3528 && n4 <= 3589 && len >= 16 && len <= 19) return 'JCB';
  if ((n2 === 36 || n2 === 38 || (n3 >= 300 && n3 <= 305)) && len >= 14 && len <= 19) return 'Diners Club';
  if (n2 === 62 && len >= 16 && len <= 19) return 'UnionPay';
  return null;
}

/** IBAN lengths per country (SWIFT IBAN Registry). */
export const IBAN_LENGTH: Record<string, number> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29, BY: 28, CH: 21, CR: 22,
  CY: 28, CZ: 24, DE: 22, DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22,
  GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30,
  KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24, ME: 22, MK: 19, MR: 27, MT: 31,
  MU: 30, NL: 18, NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, SA: 24, SC: 31, SE: 24,
  SI: 19, SK: 24, SM: 27, ST: 25, SV: 28, TL: 23, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20,
};

/** ISO 13616 mod-97 check (after moving the first four characters to the end). */
export function ibanValid(raw: string): boolean {
  const s = raw.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(s)) return false;
  if (IBAN_LENGTH[s.slice(0, 2)] !== s.length) return false;
  const moved = s.slice(4) + s.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const v = ch >= 'A' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v) rem = (rem * 10 + (d.charCodeAt(0) - 48)) % 97;
  }
  return rem === 1;
}

/** ISO 3166-1 alpha-2 codes used for BIC country positions (subset sufficient for structure checks). */
const ISO_COUNTRIES = new Set(
  (
    'AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CU CV CY CZ ' +
    'DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW GY HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP ' +
    'KE KG KH KI KM KN KP KR KW KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MH MK ML MM MN MO MR MT MU MV MW MX MY MZ NA NE NG NI ' +
    'NL NO NP NR NZ OM PA PE PG PH PK PL PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL ' +
    'TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VG VN VU WS XK YE ZA ZM ZW'
  ).split(' '),
);
export const isCountryCode = (cc: string) => ISO_COUNTRIES.has(cc);

/** ISO 9362 BIC structure: 4 letters (institution) + country + 2 alnum location (+ 3 alnum branch). */
export function bicValid(s: string): boolean {
  return /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/.test(s) && isCountryCode(s.slice(4, 6));
}

/** ABA routing number checksum (3-7-1 weights) and Federal Reserve prefix ranges. */
export function abaValid(d: string): boolean {
  if (!/^\d{9}$/.test(d)) return false;
  const p = +d.slice(0, 2);
  if (!((p >= 0 && p <= 12) || (p >= 21 && p <= 32) || (p >= 61 && p <= 72) || p === 80)) return false;
  const n = [...d].map(Number);
  const s = 3 * (n[0]! + n[3]! + n[6]!) + 7 * (n[1]! + n[4]! + n[7]!) + (n[2]! + n[5]! + n[8]!);
  return s % 10 === 0;
}

/** SSA structural rules: area 001–899 except 666, group ≠ 00, serial ≠ 0000; known advertising numbers excluded. */
export function ssnValid(d: string): boolean {
  if (!/^\d{9}$/.test(d)) return false;
  const area = +d.slice(0, 3);
  const group = +d.slice(3, 5);
  const serial = +d.slice(5);
  if (area === 0 || area === 666 || area >= 900 || group === 0 || serial === 0) return false;
  return d !== '078051120' && d !== '219099999';
}

/** IRS ITIN: 9XX-YY-XXXX with YY in 50–65, 70–88, 90–92, 94–99. */
export function itinValid(d: string): boolean {
  if (!/^9\d{8}$/.test(d)) return false;
  const g = +d.slice(3, 5);
  return (g >= 50 && g <= 65) || (g >= 70 && g <= 88) || (g >= 90 && g <= 92) || (g >= 94 && g <= 99);
}

const EIN_PREFIXES = new Set(
  (
    '01 02 03 04 05 06 10 11 12 13 14 15 16 20 21 22 23 24 25 26 27 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 ' +
    '50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 71 72 73 74 75 76 77 80 81 82 83 84 85 86 87 88 90 91 92 93 94 95 98 99'
  ).split(' '),
);
/** IRS EIN campus prefixes. */
export const einValid = (d: string) => /^\d{9}$/.test(d) && EIN_PREFIXES.has(d.slice(0, 2));

/* ---------------- ICAO 9303 MRZ ---------------- */

export function mrzCharValue(ch: string): number {
  if (ch >= '0' && ch <= '9') return ch.charCodeAt(0) - 48;
  if (ch >= 'A' && ch <= 'Z') return ch.charCodeAt(0) - 55;
  return 0; // '<' filler
}

/** ICAO 9303 Part 3 §4.9 check digit: weights 7,3,1 repeating, sum mod 10. */
export function mrzCheckDigit(field: string): number {
  let s = 0;
  for (let i = 0; i < field.length; i++) s += mrzCharValue(field[i]!) * [7, 3, 1][i % 3]!;
  return s % 10;
}

const checkOk = (field: string, digit: string | undefined) => digit !== undefined && /\d|</.test(digit) && mrzCheckDigit(field) === (digit === '<' ? 0 : +digit);

export interface MrzResult {
  format: 'TD1' | 'TD2' | 'TD3';
  checks: number;
  passed: number;
  /** Document number field position within line index `docLine`. */
  docLine: number;
  docStart: number;
  docEnd: number;
}

/** Validate MRZ lines (already normalised to [A-Z0-9<]). Returns null if the structure does not match. */
export function validateMrz(lines: string[]): MrzResult | null {
  const L = lines.map((l) => l.trim());
  if (L.length === 2 && L[0]!.length === 44 && L[1]!.length === 44) {
    const l2 = L[1]!;
    const fields: [string, string | undefined][] = [
      [l2.slice(0, 9), l2[9]],
      [l2.slice(13, 19), l2[19]],
      [l2.slice(21, 27), l2[27]],
      [l2.slice(28, 42), l2[42]],
      [l2.slice(0, 10) + l2.slice(13, 20) + l2.slice(21, 43), l2[43]],
    ];
    return { format: 'TD3', checks: 5, passed: fields.filter(([f, c]) => checkOk(f, c)).length, docLine: 1, docStart: 0, docEnd: 9 };
  }
  if (L.length === 2 && L[0]!.length === 36 && L[1]!.length === 36) {
    const l2 = L[1]!;
    const fields: [string, string | undefined][] = [
      [l2.slice(0, 9), l2[9]],
      [l2.slice(13, 19), l2[19]],
      [l2.slice(21, 27), l2[27]],
      [l2.slice(0, 10) + l2.slice(13, 20) + l2.slice(21, 35), l2[35]],
    ];
    return { format: 'TD2', checks: 4, passed: fields.filter(([f, c]) => checkOk(f, c)).length, docLine: 1, docStart: 0, docEnd: 9 };
  }
  if (L.length === 3 && L.every((l) => l.length === 30)) {
    const [l1, l2] = [L[0]!, L[1]!];
    const fields: [string, string | undefined][] = [
      [l1.slice(5, 14), l1[14]],
      [l2.slice(0, 6), l2[6]],
      [l2.slice(8, 14), l2[14]],
      [l1.slice(5, 30) + l2.slice(0, 7) + l2.slice(8, 15) + l2.slice(18, 29), l2[29]],
    ];
    return { format: 'TD1', checks: 4, passed: fields.filter(([f, c]) => checkOk(f, c)).length, docLine: 0, docStart: 5, docEnd: 14 };
  }
  return null;
}

/* ---------------- VIN (ISO 3779 / 49 CFR 565) ---------------- */

const VIN_VALUE: Record<string, number> = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3,
  U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
};
const VIN_WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

export const vinFormat = (s: string) => /^[A-HJ-NPR-Z0-9]{17}$/.test(s) && /\d/.test(s) && /[A-Z]/.test(s);

/** North-American check digit in position 9 (mandatory in the US/Canada; optional elsewhere). */
export function vinCheckDigitOk(s: string): boolean {
  if (!vinFormat(s)) return false;
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    const ch = s[i]!;
    const v = ch >= '0' && ch <= '9' ? +ch : VIN_VALUE[ch]!;
    sum += v * VIN_WEIGHTS[i]!;
  }
  const r = sum % 11;
  return s[8] === (r === 10 ? 'X' : String(r));
}

/* ---------------- Poland ---------------- */

/** PESEL: weights 1-3-7-9 repeating, check = (10 − sum mod 10) mod 10, plus birth-date encoding. */
export function peselValid(d: string): boolean {
  if (!/^\d{11}$/.test(d)) return false;
  const w = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3];
  let s = 0;
  for (let i = 0; i < 10; i++) s += (+d[i]!) * w[i]!;
  if ((10 - (s % 10)) % 10 !== +d[10]!) return false;
  const yy = +d.slice(0, 2);
  let mm = +d.slice(2, 4);
  const dd = +d.slice(4, 6);
  let century = 1900;
  if (mm > 80) [century, mm] = [1800, mm - 80];
  else if (mm > 60) [century, mm] = [2200, mm - 60];
  else if (mm > 40) [century, mm] = [2100, mm - 40];
  else if (mm > 20) [century, mm] = [2000, mm - 20];
  return isCalendarDate(century + yy, mm, dd, 1800, 2299);
}

/** NIP: weights 6,5,7,2,3,4,5,6,7; sum mod 11 equals the last digit (10 is invalid). */
export function nipValid(d: string): boolean {
  if (!/^\d{10}$/.test(d)) return false;
  const w = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  let s = 0;
  for (let i = 0; i < 9; i++) s += (+d[i]!) * w[i]!;
  const c = s % 11;
  return c !== 10 && c === +d[9]!;
}

/** REGON (9 or 14 digits): weighted sum mod 11, 10 → 0. */
export function regonValid(d: string): boolean {
  const w = d.length === 9 ? [8, 9, 2, 3, 4, 5, 6, 7] : d.length === 14 ? [2, 4, 8, 5, 0, 9, 7, 3, 6, 1, 2, 4, 8] : null;
  if (!w || !/^\d+$/.test(d)) return false;
  let s = 0;
  for (let i = 0; i < w.length; i++) s += (+d[i]!) * w[i]!;
  return (s % 11) % 10 === +d[w.length]!;
}

/** Polish ID card: AAA + check digit + 5 digits; weights 7,3,1 over letters and digits 5–9, sum mod 10. */
export function plIdCardValid(s: string): boolean {
  if (!/^[A-Z]{3}\d{6}$/.test(s)) return false;
  const v = (ch: string) => (ch >= 'A' ? ch.charCodeAt(0) - 55 : +ch);
  const w = [7, 3, 1, 0, 7, 3, 1, 7, 3];
  let sum = 0;
  for (let i = 0; i < 9; i++) if (i !== 3) sum += v(s[i]!) * w[i]!;
  return sum % 10 === +s[3]!;
}

/* ---------------- Ukraine ---------------- */

/** RNOKPP (individual tax number): weights −1,5,7,9,4,6,10,5,7; (sum mod 11) mod 10. */
export function uaTaxIdValid(d: string): boolean {
  if (!/^\d{10}$/.test(d)) return false;
  const w = [-1, 5, 7, 9, 4, 6, 10, 5, 7];
  let s = 0;
  for (let i = 0; i < 9; i++) s += (+d[i]!) * w[i]!;
  return (((s % 11) + 11) % 11) % 10 === +d[9]!;
}

/** UNZR: YYYYMMDD-NNNNC; date part must be a calendar date. */
export function unzrDateOk(d: string): boolean {
  const m = /^(\d{4})(\d{2})(\d{2})-?\d{5}$/.exec(d);
  return !!m && isCalendarDate(+m[1]!, +m[2]!, +m[3]!, 1900, 2099);
}

/** UNZR check digit: weights 7,3,1 repeating over the 12 preceding digits, sum mod 10 (supporting evidence only). */
export function unzrCheckOk(d: string): boolean {
  const x = digitsOnly(d);
  if (x.length !== 13) return false;
  let s = 0;
  for (let i = 0; i < 12; i++) s += (+x[i]!) * [7, 3, 1][i % 3]!;
  return s % 10 === +x[12]!;
}

/* ---------------- Canada / UK / Germany ---------------- */

/** SIN: 9 digits, Luhn; first digit 0 and 8 are not used for individuals. */
export const sinValid = (d: string) => /^[1-79]\d{8}$/.test(d) && luhn(d);

/** UK NINO (HMRC NIM39110): disallowed first/second letters and prefixes; suffix A–D. */
export function ninoValid(s: string): boolean {
  const x = s.replace(/\s+/g, '').toUpperCase();
  return /^(?!BG|GB|KN|NK|NT|TN|ZZ)[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z]\d{6}[A-D]$/.test(x);
}

/** German Steuer-ID: 11 digits, first ≠ 0, one digit repeated 2–3× in the first 10, ISO 7064 MOD 11,10 check digit. */
export function deTaxIdValid(d: string): boolean {
  if (!/^[1-9]\d{10}$/.test(d)) return false;
  const counts = new Map<string, number>();
  for (const ch of d.slice(0, 10)) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  const repeated = [...counts.values()].filter((c) => c > 1);
  if (repeated.length !== 1 || repeated[0]! > 3) return false;
  if (/(\d)\1\1/.test(d.slice(0, 10))) return false;
  let product = 10;
  for (let i = 0; i < 10; i++) {
    let sum = ((+d[i]!) + product) % 10;
    if (sum === 0) sum = 10;
    product = (sum * 2) % 11;
  }
  const check = 11 - product === 10 ? 0 : 11 - product;
  return check === +d[10]!;
}

/* ---------------- dates ---------------- */

export function isCalendarDate(year: number, month: number, day: number, minYear = 1900, maxYear = 2099): boolean {
  if (![year, month, day].every(Number.isInteger)) return false;
  if (year < minYear || year > maxYear || month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
}

/* ---------------- network / digital ---------------- */

export function ipv4Valid(s: string): boolean {
  const parts = s.split('.');
  return parts.length === 4 && parts.every((p) => /^(?:0|[1-9]\d{0,2})$/.test(p) && +p <= 255);
}

export function isPrivateIpv4(s: string): boolean {
  const [a, b] = s.split('.').map(Number) as [number, number];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

/** RFC 4291 §2.2 text forms (no zone id), including embedded IPv4. */
export function ipv6Valid(s: string): boolean {
  if (s.length < 2 || s.length > 45 || !/^[0-9A-Fa-f:.]+$/.test(s)) return false;
  let head = s;
  let v4groups = 0;
  const lastColon = s.lastIndexOf(':');
  if (s.includes('.')) {
    if (!ipv4Valid(s.slice(lastColon + 1))) return false;
    head = s.slice(0, lastColon + 1) + '0:0';
    v4groups = 0;
  }
  const dbl = head.split('::');
  if (dbl.length > 2) return false;
  const groups = (part: string) => (part === '' ? [] : part.split(':'));
  const left = groups(dbl[0]!);
  const right = dbl.length === 2 ? groups(dbl[1]!) : [];
  const all = [...left, ...right];
  if (!all.every((g) => /^[0-9A-Fa-f]{1,4}$/.test(g))) return false;
  const n = all.length + v4groups;
  return dbl.length === 2 ? n < 8 : n === 8;
}

/** Shannon entropy in bits per character. */
export function entropy(s: string): number {
  if (!s) return 0;
  const f = new Map<string, number>();
  for (const ch of s) f.set(ch, (f.get(ch) ?? 0) + 1);
  let h = 0;
  for (const c of f.values()) {
    const p = c / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

function b64urlDecode(s: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(s) || s.length > 4096) return null;
  try {
    const b = s.replace(/-/g, '+').replace(/_/g, '/');
    return atob(b + '='.repeat((4 - (b.length % 4)) % 4));
  } catch {
    return null;
  }
}

/** JWT (RFC 7519): header and payload decode to JSON objects and the header names an "alg". */
export function jwtValid(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0]!.length < 10 || parts[1]!.length < 10) return false;
  try {
    const header = JSON.parse(b64urlDecode(parts[0]!) ?? 'null') as unknown;
    const payload = JSON.parse(b64urlDecode(parts[1]!) ?? 'null') as unknown;
    return (
      !!header && typeof header === 'object' && typeof (header as { alg?: unknown }).alg === 'string' &&
      !!payload && typeof payload === 'object'
    );
  } catch {
    return false;
  }
}

/* ---------------- Bech32 / Bech32m (BIP-173, BIP-350) ---------------- */

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

function bech32Polymod(values: number[]): number {
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = (((chk & 0x1ffffff) << 5) ^ v) >>> 0;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk = (chk ^ G[i]!) >>> 0;
  }
  return chk;
}

/** Valid Bech32 or Bech32m string with the given human-readable part (e.g. "bc"). */
export function bech32Valid(s: string, hrps: string[] = ['bc', 'tb']): boolean {
  if (s.length < 14 || s.length > 90) return false;
  const lower = s.toLowerCase();
  if (s !== lower && s !== s.toUpperCase()) return false;
  const pos = lower.lastIndexOf('1');
  if (pos < 1 || pos + 7 > lower.length) return false;
  const hrp = lower.slice(0, pos);
  if (!hrps.includes(hrp)) return false;
  const data: number[] = [];
  for (const ch of lower.slice(pos + 1)) {
    const v = BECH32_CHARSET.indexOf(ch);
    if (v < 0) return false;
    data.push(v);
  }
  const expand = [...[...hrp].map((c) => c.charCodeAt(0) >> 5), 0, ...[...hrp].map((c) => c.charCodeAt(0) & 31)];
  const pm = bech32Polymod([...expand, ...data]);
  return pm === 1 || pm === 0x2bc830a3;
}

/** ICD-10 / ICD-10-CM code structure (category letter, 2 chars, optional extension). */
export const icd10Format = (s: string) => /^[A-TV-Z]\d[0-9AB](?:\.[0-9A-TV-Z]{1,4})?$/.test(s);
