/**
 * Detection engine behaviour on STUB layouts (hand-written word boxes, not OCR).
 * All values are synthetic (test card numbers, specimen documents, example.com).
 */
import { describe, expect, it } from 'vitest';
import { applyProfile, buildTextPage, createDefaultRegistry, createEngine, DEFAULT_RECOGNIZERS, PROFILES } from '../../src/modules/detection';
import { CATALOG } from '../../src/modules/detection/catalog';
import { DetectionEngine } from '../../src/modules/detection/engine/engine';
import type { Recognizer } from '../../src/modules/detection/engine/core';
import { RecognizerRegistry } from '../../src/modules/detection/engine/registry';
import { resolveCandidates } from '../../src/modules/detection/engine/resolver';
import type { Candidate } from '../../src/modules/detection/types';
import { textPageOf } from '../helpers/textLayout';

const engine = createEngine();
type Line = Parameters<typeof textPageOf>[0][number];
function detect(lines: Line[], profile = PROFILES.general, conf?: number): Candidate[] {
  return applyProfile(engine.analyzePage(buildTextPage(textPageOf(lines, { conf }))), profile);
}
const find = (cs: Candidate[], entity: string) => cs.filter((c) => c.entityType === entity);
const summary = (cs: Candidate[]) => cs.map((c) => `${c.entityType}:${c.text}`);

describe('contact recognizers', () => {
  it('email: positive, boundary and negative', () => {
    const cs = detect(['Contact alex.example@example.com today', 'not an email: alex@@example.com or a..b@example.com', 'user@localhost']);
    expect(summary(find(cs, 'EMAIL_ADDRESS'))).toEqual(['EMAIL_ADDRESS:alex.example@example.com']);
  });

  it('phone: formatted NANP and international, unformatted only with a label', () => {
    const cs = detect(['Call (202) 555-0142 or +48 600 123 456', 'Order 2025550142 shipped', 'Mobile: 2025550143']);
    const phones = summary(find(cs, 'PHONE_NUMBER'));
    expect(phones).toContain('PHONE_NUMBER:(202) 555-0142');
    expect(phones).toContain('PHONE_NUMBER:+48 600 123 456');
    expect(phones).toContain('PHONE_NUMBER:2025550143');
    expect(phones.some((p) => p.includes('2025550142'))).toBe(false);
  });

  it('fax label reclassifies a phone number', () => {
    expect(summary(detect(['Fax: (202) 555-0199']))).toEqual(['FAX_NUMBER:(202) 555-0199']);
  });

  it('dates: calendar-validated; labelled DOB is selected, unlabelled date is only suggested', () => {
    const cs = detect(['Date of birth: 14 May 1995', 'Meeting on 2024-03-05', 'Bad date 2023-02-30']);
    const dob = find(cs, 'DATE_OF_BIRTH')[0]!;
    expect(dob.text).toBe('14 May 1995');
    expect(dob.confidence).toBe('high');
    expect(dob.defaultSelected).toBe(true);
    const plain = find(cs, 'DATE');
    expect(plain.map((c) => c.text)).toEqual(['2024-03-05']);
    expect(plain[0]!.defaultSelected).toBe(false);
  });

  it('negative context: an invoice date is low confidence', () => {
    const c = find(detect(['Invoice date: 2024-01-03']), 'DATE')[0]!;
    expect(c.confidence).toBe('low');
    expect(c.evidence.some((e) => e.kind === 'negative-context')).toBe(true);
  });

  it('street address with its city/state/ZIP line under a label', () => {
    const cs = detect(['Address: 742 Evergreen Terrace', [190, 'Springfield, IL 62704']]);
    expect(cs).toHaveLength(1);
    expect(cs[0]!.entityType).toBe('HOME_ADDRESS');
    expect(cs[0]!.regions).toHaveLength(2);
  });

  it('honorific names, but not "Dear Customer"', () => {
    const cs = detect(['Dear Ms Jane Roe,', 'Dear Customer,', 'Signed by Mr. John Q Public']);
    expect(find(cs, 'PERSON_NAME').map((c) => c.text)).toEqual(['Jane Roe', 'John Q Public']);
  });
});

describe('label–value layout analysis', () => {
  it('same line, next cell, below, and several pairs per line', () => {
    const cs = detect([
      'Full name: Alex Example   Phone: (202) 555-0142',
      'Passport No. | X12345678',
      'Employee ID',
      'EMP-00417',
    ]);
    expect(summary(cs)).toEqual(
      expect.arrayContaining(['PERSON_NAME:Alex Example', 'PHONE_NUMBER:(202) 555-0142', 'PASSPORT_NUMBER:X12345678', 'EMPLOYEE_ID:EMP-00417']),
    );
  });

  it('table header → column values', () => {
    // Aligned columns at x = 100 / 700 / 1300 (three lines per row at the same y).
    const cols = (y: number, a: string, b: string, c: string): Line[] => [[100, y, a], [700, y, b], [1300, y, c]];
    const cs = detect([...cols(100, 'Name', 'SSN', 'Date of birth'), ...cols(160, 'Alex Example', '123-45-6789', '05/14/1995'), ...cols(220, 'Jamie Sample', '234-56-7890', '1988-11-02')]);
    expect(find(cs, 'US_SSN')).toHaveLength(2);
    expect(find(cs, 'DATE_OF_BIRTH')).toHaveLength(2);
    expect(find(cs, 'PERSON_NAME').map((c) => c.text)).toEqual(['Alex Example', 'Jamie Sample']);
  });

  it('non-sensitive captions do not create findings ("Company name", "Total")', () => {
    const cs = detect(['Company name: Example Widgets LLC', 'Total: $1,250.00', 'Description: Consulting services']);
    expect(cs).toEqual([]);
  });

  it('weak captions require a separator', () => {
    expect(detect(['City council meeting notes'])).toEqual([]);
    expect(summary(detect(['City: Springfield']))).toEqual(['CITY:Springfield']);
  });

  it('secrets and money', () => {
    const cs = detect(['Password: hunter2-Example', 'Annual income: $84,000 per year', 'PIN: 4821']);
    expect(summary(cs)).toEqual(['PASSWORD:hunter2-Example', 'ANNUAL_INCOME:$84,000 per year', 'PIN_CODE:4821']);
    expect(find(cs, 'PASSWORD')[0]!.secret).toBe(true);
  });

  it('labelled checksum identifiers record validation; a failed checksum lowers confidence', () => {
    const ok = find(detect(['PESEL: 44051401359']), 'PL_PESEL')[0]!;
    expect(ok.confidence).toBe('high');
    expect(ok.evidence.some((e) => e.kind === 'validation-pass')).toBe(true);
    const bad = find(detect(['PESEL: 44051401358']), 'PL_PESEL')[0]!;
    expect(bad.confidence).toBe('medium');
    expect(bad.evidence.some((e) => e.kind === 'validation-fail')).toBe(true);
  });
});

describe('government and financial recognizers', () => {
  it('SSN with separators is found; invalid areas and plain digits without label are not', () => {
    const cs = detect(['Ref 123-45-6789', 'Ref 666-45-6789', 'Ref 123456789']);
    expect(summary(find(cs, 'US_SSN'))).toEqual(['US_SSN:123-45-6789']);
  });

  it('SSN after OCR confusable repair carries evidence and lower score', () => {
    const c = find(detect(['SSN: 123-45-67B9']), 'US_SSN')[0]!;
    expect(c).toBeDefined();
    expect(c.evidence.some((e) => e.kind === 'ocr-repair')).toBe(true);
  });

  it('payment card: Luhn + issuer; random 16 digits are not cards', () => {
    const cs = detect(['Visa 4111 1111 1111 1111', 'Ref 1234 5678 1234 5678', 'Amex 3782 822463 10005']);
    expect(summary(find(cs, 'CREDIT_CARD_NUMBER'))).toEqual(['CREDIT_CARD_NUMBER:4111 1111 1111 1111', 'CREDIT_CARD_NUMBER:3782 822463 10005']);
  });

  it('IBAN trimmed to the registered length; bad checksum dropped without a label', () => {
    const cs = detect(['Pay to GB82 WEST 1234 5698 7654 32 REF', 'GB82 WEST 1234 5698 7654 33']);
    expect(summary(find(cs, 'IBAN'))).toEqual(['IBAN:GB82 WEST 1234 5698 7654 32']);
  });

  it('ambiguous national numbers are listed but not pre-selected without a label', () => {
    const plain = find(detect(['Number 44051401359']), 'PL_PESEL')[0]!;
    expect(plain.confidence).toBe('medium');
    expect(plain.defaultSelected).toBe(false);
    const labelled = find(detect(['PESEL 44051401359']), 'PL_PESEL')[0]!;
    expect(labelled.defaultSelected).toBe(true);
  });

  it('context-only numbers (ABA, RNOKPP) need a label', () => {
    expect(find(detect(['Number 011000015']), 'US_ROUTING_NUMBER')).toEqual([]);
    expect(find(detect(['Routing number: 011000015']), 'US_ROUTING_NUMBER')).toHaveLength(1);
    expect(find(detect(['RNOKPP: 3184710691']), 'UA_TAX_ID')).toHaveLength(1);
  });

  it('MRZ (TD3 specimen) as one multi-line candidate', () => {
    const cs = detect(['P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', 'L898902C36UTO7408122F1204159ZE184226B<<<<<10']);
    const m = find(cs, 'MRZ');
    expect(m).toHaveLength(1);
    expect(m[0]!.regions.length).toBe(2);
    expect(m[0]!.confidence).toBe('high');
  });

  it('UK NINO, USCIS receipt and VIN', () => {
    const cs = detect(['NI: AB 12 34 56 C', 'Receipt EAC2190000001', 'Vehicle 1M8GDM9AXKP042788']);
    expect(find(cs, 'UK_NINO')).toHaveLength(1);
    expect(find(cs, 'USCIS_RECEIPT_NUMBER')).toHaveLength(1);
    expect(find(cs, 'VIN')).toHaveLength(1);
  });
});

describe('digital credentials and network', () => {
  const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'synthetic-user-1' })}.ZmFrZS1zaWduYXR1cmU`;

  it('provider tokens are secrets with a provider label (synthetic, non-working values)', () => {
    const cs = detect(['key AKIAEXAMPLEEXAMPLE12', 'ghp_EXAMPLEexampleEXAMPLEexample01234567', `jwt ${jwt}`]);
    const aws = find(cs, 'API_KEY')[0]!;
    expect(aws.label).toBe('AWS access key ID');
    expect(aws.secret).toBe(true);
    expect(find(cs, 'ACCESS_TOKEN')[0]!.label).toBe('GitHub token');
    expect(find(cs, 'JWT_TOKEN')).toHaveLength(1);
  });

  it('connection strings, env secrets and placeholders', () => {
    const cs = detect(['DATABASE_URL=postgres://app:Example-Pass-1@db.internal:5432/app', 'DB_PASSWORD=${DB_PASSWORD}', 'API_SECRET=zq8XkP2mLr7Vt']);
    expect(find(cs, 'DATABASE_CONNECTION_STRING')).toHaveLength(1);
    expect(find(cs, 'PASSWORD')).toHaveLength(0);
    expect(find(cs, 'API_KEY')).toHaveLength(1);
  });

  it('private key block spans BEGIN..END rows', () => {
    const cs = detect(['-----BEGIN OPENSSH PRIVATE KEY-----', 'b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAAB', 'AAAAMwAAAAtzc2gtZWQyNTUxOQAAACBFeGFtcGxlRXhhbXBsZQ', '-----END OPENSSH PRIVATE KEY-----']);
    const k = find(cs, 'SSH_PRIVATE_KEY');
    expect(k).toHaveLength(1);
    expect(k[0]!.regions).toHaveLength(4);
  });

  it('IP addresses: version numbers are not addresses; technical profile pre-selects IPs', () => {
    const lines: Line[] = ['Server 10.0.12.7 is down', 'version 1.2.3.4'];
    const general = detect(lines);
    const ip = find(general, 'IPV4_ADDRESS');
    expect(ip.find((c) => c.text === '10.0.12.7')!.defaultSelected).toBe(false);
    expect(ip.find((c) => c.text === '1.2.3.4')!.confidence).toBe('low');
    const tech = detect(lines, PROFILES.technical);
    expect(find(tech, 'IPV4_ADDRESS').find((c) => c.text === '10.0.12.7')!.defaultSelected).toBe(true);
  });
});

describe('confidence and evidence', () => {
  it('low OCR confidence lowers the score and is explained', () => {
    const c = detect(['Email: alex@example.com'], PROFILES.general, 40)[0]!;
    expect(c.evidence.some((e) => e.kind === 'low-ocr')).toBe(true);
    expect(c.score).toBeLessThan(0.9);
  });

  it('evidence never contains the detected value', () => {
    const cs = detect(['Name: Alex Example', 'SSN: 123-45-6789', 'Password: hunter2-Example', 'Email: alex@example.com']);
    for (const c of cs) for (const e of c.evidence) expect(e.label).not.toContain(c.text);
  });

  it('is deterministic (same input → identical output, stable ids)', () => {
    const lines: Line[] = ['Name: Alex Example', 'Phone: (202) 555-0142', 'SSN 123-45-6789'];
    expect(JSON.stringify(detect(lines))).toBe(JSON.stringify(detect(lines)));
  });

  it('every candidate uses a catalog entity with a matching category', () => {
    const cs = detect(['Name: Alex Example', 'IBAN: DE89 3704 0044 0532 0130 00', 'Server 10.0.0.1']);
    for (const c of cs) expect(CATALOG[c.entityType].category).toBe(c.category);
  });
});

describe('resolver', () => {
  const base = (over: Partial<Candidate>): Candidate => ({
    id: 'x', pageIndex: 0, entityType: 'DATE', category: 'personal', label: 'Date', region: { x: 0.1, y: 0.1, w: 0.2, h: 0.02 },
    regions: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.02 }], pixelBox: { x0: 0, y0: 0, x1: 1, y1: 1 }, spanIds: ['a'], text: 't',
    minOcrConfidence: 90, recognizerId: 'r1', recognizerVersion: '1.0.0', methods: ['pattern'], confidence: 'medium', score: 0.55,
    geometry: 'reliable', evidence: [], secret: false, defaultSelected: false, ...over,
  });

  it('merges overlapping findings, keeps the higher score and unions regions', () => {
    const a = base({ id: 'a' });
    const b = base({ id: 'b', entityType: 'DATE_OF_BIRTH', score: 0.85, confidence: 'high', recognizerId: 'r2', region: { x: 0.11, y: 0.1, w: 0.22, h: 0.02 } });
    const r = resolveCandidates([a, b]);
    expect(r).toHaveLength(1);
    expect(r[0]!.entityType).toBe('DATE_OF_BIRTH');
    expect(r[0]!.region.w).toBeCloseTo(0.23, 5);
    expect(r[0]!.evidence.some((e) => e.label.startsWith('Also matches'))).toBe(true);
  });

  it('never merges across pages and is order-independent', () => {
    const a = base({ id: 'a' });
    const b = base({ id: 'b', pageIndex: 1 });
    expect(resolveCandidates([a, b])).toHaveLength(2);
    const c = base({ id: 'c', score: 0.7 });
    expect(JSON.stringify(resolveCandidates([a, c]))).toBe(JSON.stringify(resolveCandidates([c, a])));
  });
});

describe('registry', () => {
  it('rejects duplicates, bad versions and unknown entities', () => {
    const reg = new RecognizerRegistry();
    const r: Recognizer = { id: 'test.r', version: '1.0.0', description: 'x', entityTypes: ['EMAIL_ADDRESS'], kind: 'pattern', find: () => [] };
    reg.register(r);
    expect(() => reg.register(r)).toThrow();
    expect(() => reg.register({ ...r, id: 'test.v', version: 'one' })).toThrow();
    expect(() => reg.register({ ...r, id: 'test.e', entityTypes: ['NOPE' as never] })).toThrow();
  });

  it('filters by entity/category/country and honours enable/disable and features', () => {
    const reg = createDefaultRegistry();
    expect(reg.list({ entity: 'PL_PESEL' }).map((r) => r.id)).toContain('pl.pesel');
    expect(reg.list({ country: 'PL' }).some((r) => r.id === 'us.ssn')).toBe(false);
    expect(reg.list({ category: 'digital' }).length).toBeGreaterThan(10);
    reg.setEnabled('contact.email', false);
    const eng = new DetectionEngine(reg);
    expect(eng.analyzePage(buildTextPage(textPageOf(['alex@example.com']))).length).toBe(0);
    reg.register({ id: 'needs.barcode', version: '1.0.0', description: 'x', entityTypes: [], kind: 'block', requires: ['barcode'], find: () => [] });
    expect(reg.active().some((r) => r.id === 'needs.barcode')).toBe(false);
    expect(reg.active(new Set(['barcode'])).some((r) => r.id === 'needs.barcode')).toBe(true);
  });

  it('a throwing recognizer does not break the page', () => {
    const reg = new RecognizerRegistry([
      ...DEFAULT_RECOGNIZERS.filter((r) => r.id === 'contact.email'),
      { id: 'test.boom', version: '1.0.0', description: 'x', entityTypes: [], kind: 'pattern', find: () => { throw new Error('boom'); } },
    ]);
    expect(new DetectionEngine(reg).analyzePage(buildTextPage(textPageOf(['alex@example.com'])))).toHaveLength(1);
  });

  it('every default recognizer only emits catalog entities that are implemented or experimental', () => {
    for (const r of DEFAULT_RECOGNIZERS) for (const e of r.entityTypes) expect(['implemented', 'experimental']).toContain(CATALOG[e].status);
  });
});

describe('profiles', () => {
  it('change selection, never the list', () => {
    const lines: Line[] = ['Name: Alex Example', 'Server 10.0.12.7', 'Annual income: $84,000'];
    const analyzed = engine.analyzePage(buildTextPage(textPageOf(lines)));
    for (const p of Object.values(PROFILES)) {
      const out = applyProfile(analyzed, p);
      expect(out.map((c) => c.id)).toEqual(analyzed.map((c) => c.id));
    }
    const custom = { ...PROFILES.custom, selectCategories: ['digital' as const] };
    const sel = applyProfile(analyzed, custom).filter((c) => c.defaultSelected).map((c) => c.entityType);
    expect(sel).not.toContain('PERSON_NAME');
  });
});

describe('OCR-tolerant secrets and e-mail (benchmark dev-split findings)', () => {
  it('e-mail split by OCR around "@" is found with an OCR-repair note and lower score', () => {
    const [c] = find(detect(['Work email: jamie.sample7 @example.net']), 'EMAIL_ADDRESS');
    expect(c!.text).toBe('jamie.sample7 @example.net');
    expect(c!.evidence.some((e) => e.kind === 'ocr-repair')).toBe(true);
    const clean = find(detect(['Work email: jamie.sample7@example.net']), 'EMAIL_ADDRESS')[0]!;
    expect(c!.score).toBeLessThan(clean.score);
    expect(find(detect(['meet @ example dot com', 'price @ 5.00 each']), 'EMAIL_ADDRESS')).toEqual([]);
  });

  it('JWT shape that does not decode (OCR errors) is kept at medium confidence; short shapes are dropped', () => {
    const corrupted = 'eyJhbGci0iJIUZIINiISINR5CCI6.eyJzdWIi0iI3NDU3ING.TC2SEAabXxEEONd5051j0';
    const [bare] = find(detect([`see ${corrupted}`]), 'JWT_TOKEN');
    expect(bare!.confidence).toBe('medium');
    const [c] = find(detect([`token ${corrupted}`]), 'JWT_TOKEN');
    expect(c!.score).toBeGreaterThan(bare!.score); // the credential label supports it (no conflict penalty)
    expect(c!.evidence.some((e) => e.kind === 'validation-fail')).toBe(true);
    expect(find(detect(['eyJabcdefghij.eyJabcdefgh.x']), 'JWT_TOKEN')).toEqual([]);
  });

  it('whole-line KEY=value secret covers the rest of the line when OCR splits the value', () => {
    const cs = detect(['SESSION_TOKEN=eyJhbGci0iJIUZIINiISINR5CCI6IKpXVCJI9.eyJzdwWIi0iI3NDU3ING. TC2SEAabXxEEONd5051j0-2Jp']);
    const [c] = cs;
    expect(cs).toHaveLength(1);
    expect(c!.entityType).toBe('JWT_TOKEN');
    expect(c!.text.endsWith('TC2SEAabXxEEONd5051j0-2Jp')).toBe(true);
    // Inside a log line the value is not extended past the first token.
    const [inLog] = find(detect(['2025-03-11 WARN retry using api_key=Zq9xLm2PvT8wR4 then gave up']), 'API_KEY');
    expect(inLog!.text).toBe('Zq9xLm2PvT8wR4');
  });

  it('a JWT refines a label-derived token type for the same value and keeps the higher score', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJlLW5vdC1yZWFs';
    const cs = detect([`ACCESS_TOKEN=${jwt}`]);
    expect(cs.map((c) => c.entityType)).toEqual(['JWT_TOKEN']);
    expect(cs[0]!.confidence).toBe('high');
  });
});
