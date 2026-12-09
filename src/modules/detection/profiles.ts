/**
 * Detection profiles change WHAT is pre-selected, never what is listed: every
 * implemented entity is still detected and shown, so switching profiles can
 * not hide a finding. Profiles are in-memory only (never persisted).
 */
import { CATALOG, ENTITY_TYPES, type EntityType, type SelectionPolicy } from './catalog';
import type { SensitiveCategory } from './types';

export type ProfileId =
  | 'general'
  | 'identity'
  | 'rental'
  | 'financial'
  | 'medical'
  | 'employment'
  | 'tax'
  | 'technical'
  | 'custom';

export interface DetectionProfile {
  id: ProfileId;
  name: string;
  description: string;
  /** Categories this profile focuses on (listed first in the review panel). */
  focus: SensitiveCategory[];
  /** Selection-policy overrides. */
  policies: Partial<Record<EntityType, SelectionPolicy>>;
  /** Custom profile: categories the user chose to pre-select (others are listed, not selected). */
  selectCategories?: SensitiveCategory[];
}

const select = (types: EntityType[], policy: SelectionPolicy = 'select-medium') =>
  Object.fromEntries(types.map((t) => [t, policy])) as Partial<Record<EntityType, SelectionPolicy>>;

export const PROFILES: Record<ProfileId, DetectionProfile> = {
  general: {
    id: 'general',
    name: 'General privacy',
    description: 'Personal details, contact information, identifiers and credentials.',
    focus: ['personal', 'contact', 'government', 'financial', 'digital'],
    policies: {},
  },
  identity: {
    id: 'identity',
    name: 'Identity documents',
    description: 'Passports, ID cards, permits, MRZ and document numbers.',
    focus: ['government', 'personal'],
    policies: select(['NATIONALITY', 'CITIZENSHIP', 'PLACE_OF_BIRTH', 'GENDER', 'DATE', 'COUNTRY']),
  },
  rental: {
    id: 'rental',
    name: 'Rental application',
    description: 'Applicant details, income, employer, references and bank details.',
    focus: ['personal', 'contact', 'financial', 'employment'],
    policies: select(['ANNUAL_INCOME', 'SALARY', 'EMPLOYER', 'JOB_TITLE', 'CREDIT_SCORE', 'EMPLOYMENT_DATE', 'ASSET_VALUE']),
  },
  financial: {
    id: 'financial',
    name: 'Financial',
    description: 'Card and account numbers, balances, transactions and tax figures.',
    focus: ['financial', 'personal', 'contact'],
    policies: select(['TAX_AMOUNT', 'ASSET_VALUE', 'CRYPTO_WALLET_ADDRESS', 'INVOICE_NUMBER', 'TRANSACTION_ID']),
  },
  medical: {
    id: 'medical',
    name: 'Medical',
    description: 'Patient identifiers, insurance numbers, codes and appointment dates.',
    focus: ['medical', 'personal', 'contact'],
    policies: select(['MEDICAL_DIAGNOSIS', 'MEDICATION', 'MEDICATION_DOSAGE', 'DATE']),
  },
  employment: {
    id: 'employment',
    name: 'Employment',
    description: 'Employee identifiers, salary, dates and employer details.',
    focus: ['employment', 'personal', 'financial'],
    policies: select(['EMPLOYMENT_DATE', 'EMPLOYER', 'JOB_TITLE', 'EDUCATIONAL_INSTITUTION', 'SALARY']),
  },
  tax: {
    id: 'tax',
    name: 'Tax forms',
    description: 'Tax identifiers, income and tax amounts.',
    focus: ['government', 'financial', 'personal'],
    policies: select(['TAX_AMOUNT', 'ANNUAL_INCOME', 'ASSET_VALUE', 'EMPLOYER']),
  },
  technical: {
    id: 'technical',
    name: 'Technical screenshot',
    description: 'Credentials, tokens, keys, IP addresses, hostnames and internal URLs.',
    focus: ['digital', 'contact'],
    policies: select(['IPV4_ADDRESS', 'IPV6_ADDRESS', 'MAC_ADDRESS', 'INTERNAL_HOSTNAME', 'INFRASTRUCTURE_IDENTIFIER', 'UUID']),
  },
  custom: {
    id: 'custom',
    name: 'Custom',
    description: 'Choose which categories are selected automatically.',
    focus: [],
    policies: {},
    selectCategories: ['personal', 'contact', 'government', 'financial', 'medical', 'employment', 'digital', 'commercial', 'transport', 'visual', 'custom'],
  },
};

export const PROFILE_ORDER: ProfileId[] = ['general', 'identity', 'rental', 'financial', 'medical', 'employment', 'tax', 'technical', 'custom'];

export function policyFor(profile: DetectionProfile, entity: EntityType): SelectionPolicy {
  const info = CATALOG[entity];
  if (profile.selectCategories && !profile.selectCategories.includes(info.category)) return 'suggest';
  return profile.policies[entity] ?? info.policy;
}

/** Entities a profile pre-selects at medium confidence (for docs / the profile dialog). */
export function profileSelects(profile: DetectionProfile): EntityType[] {
  return ENTITY_TYPES.filter((e) => CATALOG[e].status === 'implemented' && policyFor(profile, e) !== 'suggest');
}
