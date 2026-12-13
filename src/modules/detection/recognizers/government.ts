/**
 * Government identifiers: US, international (MRZ), and the PL / UA / CA / UK / DE
 * country packs. Every checksum is taken from the issuing authority's published
 * rule (RECOGNIZER_REFERENCES.md). Numbers that are plain digit runs are marked
 * `ambiguous` or `requireContext`, so they are never pre-selected without a label.
 */
import { ev, type RawFinding, type Recognizer } from '../engine/core';
import { patternRecognizer } from '../engine/pattern';
import type { Span, TextPage } from '../text/textPage';
import * as V from '../validators';

const d = V.digitsOnly;

/* ------------------------------- United States ------------------------------ */

export const usSsn = patternRecognizer({
  id: 'us.ssn',
  description: 'US Social Security number (SSA structural rules: area, group, serial)',
  entity: 'US_SSN',
  contextEntities: ['US_SSN', 'NATIONAL_ID'],
  re: /(?<![\d-])(\d{3})([- ]?)(\d{2})\2(\d{4})(?![\d-])/,
  base: 0.6,
  format: 'SSN format (AAA-GG-SSSS)',
  validationName: 'SSA number rules',
  repair: true,
  countries: ['US'],
  negative: /\b(?:phone|tel|fax|mobile|order|invoice|tracking|routing|zip)\b/,
  validate: (v, m) => {
    if (!V.ssnValid(d(v))) return 'drop';
    return m[2] ? 'pass' : { validation: 'pass', requireContext: true };
  },
});

export const usItin = patternRecognizer({
  id: 'us.itin',
  description: 'US Individual Taxpayer Identification Number (9XX-YY-XXXX, IRS group ranges)',
  entity: 'US_ITIN',
  contextEntities: ['US_ITIN', 'US_SSN'],
  re: /(?<![\d-])9\d{2}([- ]?)\d{2}\1\d{4}(?![\d-])/,
  base: 0.6,
  format: 'ITIN format (9XX-YY-XXXX)',
  validationName: 'ITIN number ranges',
  countries: ['US'],
  validate: (v, m) => (!V.itinValid(d(v)) ? 'drop' : m[1] ? 'pass' : { validation: 'pass', requireContext: true }),
});

export const usEin = patternRecognizer({
  id: 'us.ein',
  description: 'US Employer Identification Number (NN-NNNNNNN with an IRS campus prefix)',
  entity: 'US_EIN',
  re: /(?<![\d-])\d{2}-\d{7}(?![\d-])/,
  base: 0.45,
  ambiguous: true,
  format: 'EIN format (NN-NNNNNNN)',
  validationName: 'EIN prefix',
  countries: ['US'],
  validate: (v) => (V.einValid(d(v)) ? 'pass' : 'drop'),
});

export const usANumber = patternRecognizer({
  id: 'us.a-number',
  description: 'USCIS Alien Registration Number (A + 8 or 9 digits)',
  entity: 'US_A_NUMBER',
  re: /(?<![A-Za-z0-9-])A[- ]?(?:\d{3}[- ]?\d{3}[- ]?\d{3}|\d{8})(?![\d-])/,
  base: 0.6,
  format: 'A-number format',
  countries: ['US'],
});

export const uscisReceipt = patternRecognizer({
  id: 'us.uscis-receipt',
  description: 'USCIS case receipt number (service-centre prefix + 10 digits)',
  entity: 'USCIS_RECEIPT_NUMBER',
  re: /\b(?:EAC|WAC|LIN|SRC|NBC|MSC|IOE|YSC)[- ]?\d{10}\b/,
  base: 0.82,
  format: 'USCIS receipt number format (service-centre prefix)',
  countries: ['US'],
});

/* --------------------------------- Poland ---------------------------------- */

export const plPesel = patternRecognizer({
  id: 'pl.pesel',
  description: 'Polish PESEL (11 digits, encoded birth date, weighted checksum)',
  entity: 'PL_PESEL',
  contextEntities: ['PL_PESEL', 'NATIONAL_ID'],
  re: /(?<![\d-])\d{11}(?![\d-])/,
  base: 0.45,
  ambiguous: true,
  format: '11-digit number',
  validationName: 'PESEL checksum and birth date',
  repair: true,
  countries: ['PL'],
  validate: (v) => (V.peselValid(d(v)) ? 'pass' : 'drop'),
});

export const plNip = patternRecognizer({
  id: 'pl.nip',
  description: 'Polish NIP tax number (10 digits, weighted mod-11 checksum; optional PL prefix)',
  entity: 'PL_NIP',
  re: /(?<![\w-])(PL\s?)?(?:\d{3}-\d{3}-\d{2}-\d{2}|\d{3}-\d{2}-\d{2}-\d{3}|\d{10})(?![\d-])/,
  base: 0.45,
  ambiguous: true,
  format: 'NIP format',
  validationName: 'NIP checksum',
  countries: ['PL'],
  validate: (v, m) => {
    if (!V.nipValid(d(v))) return 'drop';
    if (m[1]) return { validation: 'pass', ambiguous: false, base: 0.7, evidence: 'NIP format with PL prefix' };
    return /-/.test(v) ? 'pass' : { validation: 'pass', requireContext: true };
  },
});

export const plRegon = patternRecognizer({
  id: 'pl.regon',
  description: 'Polish REGON business register number (9 or 14 digits, weighted checksum)',
  entity: 'PL_REGON',
  re: /(?<![\d-])(?:\d{14}|\d{9})(?![\d-])/,
  base: 0.45,
  requireContext: true,
  format: 'REGON format',
  validationName: 'REGON checksum',
  countries: ['PL'],
  validate: (v) => (V.regonValid(v) ? 'pass' : 'drop'),
});

export const plIdCard = patternRecognizer({
  id: 'pl.id-card',
  description: 'Polish identity card number (3 letters + 6 digits with check digit)',
  entity: 'PL_ID_CARD_NUMBER',
  contextEntities: ['PL_ID_CARD_NUMBER', 'NATIONAL_ID', 'UA_ID_CARD_NUMBER'],
  re: /\b[A-Z]{3}\s?\d{6}\b/,
  base: 0.5,
  ambiguous: true,
  format: 'Polish ID card format (AAA 999999)',
  validationName: 'ID card check digit',
  countries: ['PL'],
  validate: (v) => (V.plIdCardValid(v.replace(/\s/g, '')) ? 'pass' : 'drop'),
});

/* --------------------------------- Ukraine --------------------------------- */

export const uaTaxId = patternRecognizer({
  id: 'ua.rnokpp',
  description: 'Ukrainian RNOKPP individual tax number (10 digits, weighted checksum)',
  entity: 'UA_TAX_ID',
  re: /(?<![\d-])\d{10}(?![\d-])/,
  base: 0.45,
  requireContext: true,
  format: '10-digit number',
  validationName: 'RNOKPP checksum',
  countries: ['UA'],
  validate: (v) => (V.uaTaxIdValid(v) ? 'pass' : 'drop'),
});

export const uaUnzr = patternRecognizer({
  id: 'ua.unzr',
  description: 'Ukrainian UNZR record number (YYYYMMDD-NNNNN, calendar-valid date part)',
  entity: 'UA_UNZR',
  re: /(?<![\d-])(?:19|20)\d{6}-\d{5}(?![\d-])/,
  base: 0.65,
  format: 'UNZR format (YYYYMMDD-NNNNN)',
  validationName: 'UNZR date and check digit',
  countries: ['UA'],
  validate: (v) => (!V.unzrDateOk(v) ? 'drop' : V.unzrCheckOk(v) ? 'pass' : undefined),
});

/* ------------------------------ Canada / UK / DE ---------------------------- */

export const caSin = patternRecognizer({
  id: 'ca.sin',
  description: 'Canadian Social Insurance Number (9 digits, Luhn)',
  entity: 'CA_SIN',
  re: /(?<![\d-])[1-79]\d{2}([- ]?)\d{3}\1\d{3}(?![\d-])/,
  base: 0.45,
  ambiguous: true,
  format: 'SIN format (999-999-999)',
  validationName: 'SIN Luhn checksum',
  countries: ['CA'],
  validate: (v, m) => (!V.sinValid(d(v)) ? 'drop' : m[1] ? 'pass' : { validation: 'pass', requireContext: true }),
});

export const ukNino = patternRecognizer({
  id: 'uk.nino',
  description: 'UK National Insurance number (HMRC prefix rules, suffix A–D)',
  entity: 'UK_NINO',
  re: /\b[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z]\s?\d{2}\s?\d{2}\s?\d{2}\s?[A-D]\b/,
  base: 0.7,
  format: 'NINO format (AA 99 99 99 A)',
  validationName: 'NINO prefix rules',
  countries: ['GB'],
  validate: (v) => (V.ninoValid(v) ? 'pass' : 'drop'),
});

export const deTaxId = patternRecognizer({
  id: 'de.steuer-id',
  description: 'German tax identification number (11 digits, digit-repetition rule, ISO 7064 MOD 11,10)',
  entity: 'DE_TAX_ID',
  re: /(?<![\d-])(?:\d{2} \d{3} \d{3} \d{3}|\d{11})(?![\d-])/,
  base: 0.45,
  ambiguous: true,
  format: '11-digit number',
  validationName: 'Steuer-ID checksum',
  countries: ['DE'],
  validate: (v) => (V.deTaxIdValid(d(v)) ? 'pass' : 'drop'),
});

/* ------------------------------ ICAO 9303 MRZ ------------------------------- */

const MRZ_ROW = /^[A-Z0-9<]{28,46}$/;

/** Machine-readable zone: 2×44 (TD3 passport), 2×36 (TD2) or 3×30 (TD1 ID card), check digits verified. */
export const mrz: Recognizer = {
  id: 'intl.mrz',
  version: '1.0.0',
  description: 'ICAO 9303 machine-readable zone (TD1/TD2/TD3) with check-digit verification',
  entityTypes: ['MRZ'],
  kind: 'block',
  find(page: TextPage): RawFinding[] {
    const out: RawFinding[] = [];
    const rows = page.rows.map((r) => {
      const compact = r.tokens.map((t) => t.text).join('').toUpperCase();
      return MRZ_ROW.test(compact) && (compact.match(/</g) ?? []).length >= 2 ? compact : null;
    });
    for (let i = 0; i < rows.length; i++) {
      if (!rows[i]) continue;
      const group: number[] = [i];
      while (group.length < 3 && rows[i + group.length]) group.push(i + group.length);
      const lines = group.map((g) => rows[g]!);
      const res = V.validateMrz(lines) ?? (group.length === 3 ? V.validateMrz(lines.slice(0, 2)) : null);
      const used = res ? (res.format === 'TD1' ? 3 : 2) : group.length;
      const spans: Span[] = group.slice(0, used).flatMap((g) => page.rows[g]!.cells.map((c) => ({ cell: c, start: 0, end: c.text.length })));
      const evidence = [ev('format', res ? `MRZ layout (${res.format})` : 'MRZ-like characters')];
      let base = 0.6;
      let validation: 'pass' | 'fail' | undefined;
      if (res) {
        if (res.passed === res.checks) [base, validation] = [0.8, 'pass'];
        else if (res.passed >= Math.ceil(res.checks / 2)) base = 0.75;
        else validation = 'fail';
        evidence.push(ev(res.passed === res.checks ? 'validation-pass' : 'validation-fail', `${res.passed} of ${res.checks} MRZ check digits correct`));
      }
      // A failed check usually means OCR errors in an MRZ, not "not an MRZ": keep it, but not high.
      out.push({ entityType: 'MRZ', spans, base: validation === 'fail' ? 0.85 : base, methods: res ? ['pattern', 'validation', 'layout'] : ['pattern', 'layout'], evidence, validation });
      i += used - 1;
    }
    return out;
  },
};

export const governmentRecognizers = [usSsn, usItin, usEin, usANumber, uscisReceipt, plPesel, plNip, plRegon, plIdCard, uaTaxId, uaUnzr, caSin, ukNino, deTaxId, mrz];
