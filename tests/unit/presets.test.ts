/**
 * Purpose presets (PDS-F10): General privacy and Rental application.
 *
 * Presets are non-binding UI suggestions: they change which listed findings are
 * PRE-SELECTED, never which findings are listed, and the user can still change
 * every selection. Synthetic rental-application text on a stub layout.
 */
import { describe, expect, it } from 'vitest';
import { applyProfile, buildTextPage, createEngine, PROFILES } from '../../src/modules/detection';
import { CATALOG } from '../../src/modules/detection/catalog';
import { profileSelects } from '../../src/modules/detection/profiles';
import type { Candidate } from '../../src/modules/detection/types';
import { textPageOf } from '../helpers/textLayout';

const RENTAL_FORM = [
  'RENTAL APPLICATION (SYNTHETIC SPECIMEN)',
  'Applicant name: Riley Example',
  'Email: riley.example@example.com',
  'Phone: (202) 555-0147',
  'Date of birth: 14 March 1991',
  'Current address: 42 Maple Street, Springfield, IL 62704',
  'Employer: Mockford Logistics',
  'Job title: Warehouse Analyst',
  'Start date: 03/15/2021',
  'Annual income: $54,000',
  'Total assets: $12,500',
  'Bank account (IBAN): GB82 WEST 1234 5698 7654 32',
];

const analyzed = createEngine().analyzePage(buildTextPage(textPageOf(RENTAL_FORM)));
const general = applyProfile(analyzed, PROFILES.general);
const rental = applyProfile(analyzed, PROFILES.rental);
const sel = (cs: Candidate[]) => new Set(cs.filter((c) => c.defaultSelected).map((c) => c.entityType));
const key = (c: Candidate) => `${c.entityType}|${c.pageIndex}|${c.regions.map((r) => [r.x, r.y, r.w, r.h].join(',')).join(';')}`;

describe('General privacy and Rental application presets', () => {
  it('are both offered with the expected names', () => {
    expect(PROFILES.general.name).toBe('General privacy');
    expect(PROFILES.rental.name).toBe('Rental application');
  });

  it('list exactly the same findings; only the pre-selection differs', () => {
    expect(rental.map(key)).toEqual(general.map(key));
    expect(rental.map((c) => c.confidence)).toEqual(general.map((c) => c.confidence));
  });

  it('pre-select the core personal, contact and financial identifiers in both presets', () => {
    for (const s of [sel(general), sel(rental)]) {
      for (const e of ['PERSON_NAME', 'EMAIL_ADDRESS', 'PHONE_NUMBER', 'DATE_OF_BIRTH', 'HOME_ADDRESS', 'ANNUAL_INCOME', 'IBAN'] as const) {
        expect(s.has(e), e).toBe(true);
      }
    }
  });

  it('Rental additionally pre-selects employment dates and asset values that General only lists', () => {
    for (const e of ['EMPLOYMENT_DATE', 'ASSET_VALUE'] as const) {
      expect(general.some((c) => c.entityType === e), `${e} listed`).toBe(true);
      expect(sel(general).has(e), `${e} in General`).toBe(false);
      expect(sel(rental).has(e), `${e} in Rental`).toBe(true);
    }
    expect([...sel(rental)].filter((e) => !sel(general).has(e)).sort()).toEqual(['ASSET_VALUE', 'EMPLOYMENT_DATE']);
  });

  it('never pre-select experimental free-text findings (employer, job title), even when Rental names them', () => {
    // Observed Week 6: the Rental policy lists EMPLOYER/JOB_TITLE, but experimental
    // types are suggestion-only by design, so that part of the policy has no effect.
    for (const e of ['EMPLOYER', 'JOB_TITLE'] as const) {
      expect(CATALOG[e].status).toBe('experimental');
      expect(rental.some((c) => c.entityType === e), `${e} listed`).toBe(true);
      expect(sel(rental).has(e)).toBe(false);
      expect(sel(general).has(e)).toBe(false);
    }
  });

  it('describe exactly what they pre-select (profile dialog source of truth)', () => {
    const g = new Set(profileSelects(PROFILES.general));
    const r = new Set(profileSelects(PROFILES.rental));
    expect([...r].filter((e) => !g.has(e)).sort()).toEqual(['ASSET_VALUE', 'EMPLOYMENT_DATE']);
    expect([...g].filter((e) => !r.has(e))).toEqual([]);
    for (const e of r) expect(CATALOG[e].status).toBe('implemented');
  });

  it('never pre-select special-category (manual-only) types', () => {
    for (const p of [PROFILES.general, PROFILES.rental]) {
      for (const e of profileSelects(p)) expect(CATALOG[e].status, e).toBe('implemented');
      expect(profileSelects(p)).not.toContain('RELIGIOUS_INFORMATION');
      expect(profileSelects(p)).not.toContain('IMMIGRATION_STATUS');
    }
  });

  it('are non-binding: changing a preset does not change the analysed findings it is applied to', () => {
    const before = JSON.stringify(analyzed);
    applyProfile(analyzed, PROFILES.rental);
    applyProfile(analyzed, PROFILES.general);
    expect(JSON.stringify(analyzed)).toBe(before);
  });
});
