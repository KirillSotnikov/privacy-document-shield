/**
 * Central sensitive-information catalog. One row per entity type:
 * user-facing name, category, status, default selection policy, whether the
 * value is a secret (masked preview), and the recognizers that cover it.
 *
 * Status meanings:
 *  - implemented:  automatic detection with unit tests and benchmark coverage.
 *  - experimental: automatic but not quality-gated; never pre-selected.
 *  - manual:       no automatic detection; use Find & Redact or draw a box.
 *  - deferred:     planned; not available.
 *
 * `docs/detection/SUPPORTED_ENTITIES.md` and `results/entity-coverage.json`
 * are generated from this table (tests/unit/catalog.test.ts keeps them in sync).
 */
import type { SensitiveCategory } from './types';

export type EntityStatus = 'implemented' | 'experimental' | 'manual' | 'deferred';
/** select-medium: high+medium pre-selected · select-high: only high · suggest: never pre-selected */
export type SelectionPolicy = 'select-medium' | 'select-high' | 'suggest';

export interface EntityInfo {
  name: string;
  category: SensitiveCategory;
  status: EntityStatus;
  policy: SelectionPolicy;
  secret?: boolean;
  /** How it is detected (one line, for docs). */
  method: string;
  countries?: string[];
  limits?: string;
}

const E = (
  name: string,
  category: SensitiveCategory,
  status: EntityStatus,
  policy: SelectionPolicy,
  method: string,
  extra: Partial<EntityInfo> = {},
): EntityInfo => ({ name, category, status, policy, method, ...extra });

const LABEL = 'Label–value (layout + label dictionary)';
const MANUAL = 'Find & Redact or manual box';

export const CATALOG = {
  // ---------------- personal ----------------
  PERSON_NAME: E('Name', 'personal', 'implemented', 'select-medium', `${LABEL}; honorific + capitalised words`, { limits: 'Names in running text without a label or honorific are not detected (no NER).' }),
  FIRST_NAME: E('First name', 'personal', 'implemented', 'select-medium', LABEL),
  LAST_NAME: E('Last name', 'personal', 'implemented', 'select-medium', LABEL),
  MIDDLE_NAME: E('Middle name', 'personal', 'implemented', 'select-medium', LABEL),
  MAIDEN_NAME: E('Maiden name', 'personal', 'implemented', 'select-medium', LABEL),
  ALIAS: E('Alias', 'personal', 'implemented', 'select-medium', LABEL),
  DATE_OF_BIRTH: E('Date of birth', 'personal', 'implemented', 'select-medium', `${LABEL}; calendar-validated date`),
  DATE: E('Date', 'personal', 'implemented', 'suggest', 'Date pattern, calendar-validated (no label)', { limits: 'Unlabelled dates are listed but not pre-selected.' }),
  AGE: E('Age', 'personal', 'implemented', 'select-medium', LABEL),
  PLACE_OF_BIRTH: E('Place of birth', 'personal', 'implemented', 'select-medium', LABEL),
  CITIZENSHIP: E('Citizenship', 'personal', 'implemented', 'select-medium', LABEL),
  NATIONALITY: E('Nationality', 'personal', 'implemented', 'select-medium', LABEL),
  GENDER: E('Gender', 'personal', 'implemented', 'select-medium', `${LABEL} (explicit field values only; never inferred)`),
  MARITAL_STATUS: E('Marital status', 'personal', 'implemented', 'select-medium', LABEL),
  FAMILY_MEMBER_NAME: E('Family member name', 'personal', 'implemented', 'select-medium', LABEL),
  EMERGENCY_CONTACT: E('Emergency contact', 'personal', 'implemented', 'select-medium', LABEL),

  // ---------------- contact ----------------
  EMAIL_ADDRESS: E('Email address', 'contact', 'implemented', 'select-medium', 'Pattern + structural checks; split-token repair'),
  PHONE_NUMBER: E('Phone number', 'contact', 'implemented', 'select-medium', 'NANP formatted pattern; international +CC pattern; label', { limits: 'Unformatted digit runs only with a phone label.' }),
  FAX_NUMBER: E('Fax number', 'contact', 'implemented', 'select-medium', 'Phone pattern + fax label'),
  STREET_ADDRESS: E('Street address', 'contact', 'implemented', 'select-medium', 'US-style street pattern (+ city/state/ZIP line); address labels', { limits: 'Unlabelled non-US addresses are not detected.' }),
  HOME_ADDRESS: E('Home address', 'contact', 'implemented', 'select-medium', `${LABEL}; multi-line continuation`),
  WORK_ADDRESS: E('Work address', 'contact', 'implemented', 'select-medium', `${LABEL}; multi-line continuation`),
  MAILING_ADDRESS: E('Mailing address', 'contact', 'implemented', 'select-medium', `${LABEL}; multi-line continuation`),
  APARTMENT_NUMBER: E('Apartment number', 'contact', 'implemented', 'select-medium', LABEL),
  POSTAL_CODE: E('Postal code', 'contact', 'implemented', 'select-medium', LABEL),
  CITY: E('City', 'contact', 'implemented', 'select-medium', `${LABEL} (cities in running text are not flagged)`),
  STATE_REGION: E('State or region', 'contact', 'implemented', 'select-medium', LABEL),
  COUNTRY: E('Country', 'contact', 'implemented', 'suggest', LABEL),
  GPS_COORDINATES: E('GPS coordinates', 'contact', 'implemented', 'select-medium', 'Decimal lat/long pair with range checks; label'),
  USERNAME: E('Username', 'contact', 'implemented', 'select-medium', LABEL),
  SOCIAL_MEDIA_HANDLE: E('Social media handle', 'contact', 'implemented', 'select-medium', LABEL),
  PERSONAL_URL: E('Personal website', 'contact', 'implemented', 'select-medium', LABEL),

  // ---------------- government ----------------
  PASSPORT_NUMBER: E('Passport number', 'government', 'implemented', 'select-medium', `${LABEL}; MRZ document number`, { limits: 'Covers US/UK/CA/PL/UA passport numbers when labelled; unlabelled numbers are not flagged.' }),
  NATIONAL_ID: E('National ID number', 'government', 'implemented', 'select-medium', LABEL),
  DRIVER_LICENSE: E("Driver's licence number", 'government', 'implemented', 'select-medium', LABEL, { limits: 'State formats vary; label required.' }),
  RESIDENCE_PERMIT: E('Residence permit number', 'government', 'implemented', 'select-medium', LABEL),
  VISA_NUMBER: E('Visa number', 'government', 'implemented', 'select-medium', LABEL),
  WORK_PERMIT_NUMBER: E('Work permit number', 'government', 'implemented', 'select-medium', LABEL),
  BIRTH_CERTIFICATE_NUMBER: E('Birth certificate number', 'government', 'implemented', 'select-medium', LABEL),
  MARRIAGE_CERTIFICATE_NUMBER: E('Marriage certificate number', 'government', 'implemented', 'select-medium', LABEL),
  MILITARY_ID: E('Military ID', 'government', 'implemented', 'select-medium', LABEL),
  MRZ: E('Machine-readable zone (MRZ)', 'government', 'implemented', 'select-medium', 'ICAO 9303 TD1/TD2/TD3 structure + check digits'),
  US_SSN: E('US Social Security number', 'government', 'implemented', 'select-medium', 'Pattern + SSA structural rules; label', { countries: ['US'] }),
  US_ITIN: E('US ITIN', 'government', 'implemented', 'select-medium', 'Pattern + IRS group ranges', { countries: ['US'] }),
  US_EIN: E('US EIN', 'government', 'implemented', 'select-medium', 'Pattern + IRS prefix list; label for high confidence', { countries: ['US'] }),
  US_A_NUMBER: E('USCIS A-Number', 'government', 'implemented', 'select-medium', 'A + 8–9 digits; label', { countries: ['US'] }),
  USCIS_RECEIPT_NUMBER: E('USCIS receipt number', 'government', 'implemented', 'select-medium', 'Service-centre prefix + 10 digits', { countries: ['US'] }),
  USCIS_ONLINE_ACCOUNT_NUMBER: E('USCIS online account number', 'government', 'implemented', 'select-medium', LABEL, { countries: ['US'] }),
  US_I94_NUMBER: E('I-94 number', 'government', 'implemented', 'select-medium', LABEL, { countries: ['US'] }),
  UA_TAX_ID: E('Ukrainian tax number (RNOKPP)', 'government', 'implemented', 'select-medium', '10 digits + checksum; label for high confidence', { countries: ['UA'] }),
  UA_UNZR: E('Ukrainian UNZR', 'government', 'implemented', 'select-medium', 'YYYYMMDD-NNNNC + check digit', { countries: ['UA'] }),
  UA_ID_CARD_NUMBER: E('Ukrainian ID card number', 'government', 'implemented', 'select-medium', LABEL, { countries: ['UA'] }),
  PL_PESEL: E('PESEL', 'government', 'implemented', 'select-medium', '11 digits + checksum + birth-date encoding; label for high confidence', { countries: ['PL'] }),
  PL_NIP: E('NIP (Polish tax ID)', 'government', 'implemented', 'select-medium', '10 digits + checksum; label for high confidence', { countries: ['PL'] }),
  PL_REGON: E('REGON', 'government', 'implemented', 'select-medium', '9/14 digits + checksum; label required', { countries: ['PL'] }),
  PL_ID_CARD_NUMBER: E('Polish ID card number', 'government', 'implemented', 'select-medium', '3 letters + 6 digits + check digit', { countries: ['PL'] }),
  CA_SIN: E('Canadian SIN', 'government', 'implemented', 'select-medium', '9 digits + Luhn; label for high confidence', { countries: ['CA'] }),
  UK_NINO: E('UK National Insurance number', 'government', 'implemented', 'select-medium', 'HMRC prefix rules + suffix', { countries: ['GB'] }),
  DE_TAX_ID: E('German tax ID (IdNr)', 'government', 'implemented', 'select-medium', '11 digits, repetition rule + ISO 7064 MOD 11,10; label for high confidence', { countries: ['DE'] }),

  // ---------------- financial ----------------
  CREDIT_CARD_NUMBER: E('Card number', 'financial', 'implemented', 'select-medium', 'Pattern + Luhn + issuer prefix'),
  CARD_SECURITY_CODE: E('Card security code', 'financial', 'implemented', 'select-medium', LABEL, { secret: true }),
  CARD_EXPIRATION_DATE: E('Card expiry date', 'financial', 'implemented', 'select-medium', LABEL),
  BANK_ACCOUNT_NUMBER: E('Bank account number', 'financial', 'implemented', 'select-medium', LABEL),
  IBAN: E('IBAN', 'financial', 'implemented', 'select-medium', 'Country length table + ISO 13616 mod-97'),
  SWIFT_BIC: E('SWIFT/BIC code', 'financial', 'implemented', 'select-medium', 'ISO 9362 structure + label (required)'),
  US_ROUTING_NUMBER: E('US routing number', 'financial', 'implemented', 'select-medium', 'ABA checksum + label (required)', { countries: ['US'] }),
  TRANSACTION_ID: E('Transaction ID', 'financial', 'implemented', 'select-medium', LABEL),
  LOAN_ACCOUNT_NUMBER: E('Loan account number', 'financial', 'implemented', 'select-medium', LABEL),
  INSURANCE_POLICY_NUMBER: E('Insurance policy number', 'financial', 'implemented', 'select-medium', LABEL),
  SALARY: E('Salary', 'financial', 'implemented', 'select-medium', `${LABEL} (amounts without a salary label are not flagged)`),
  ANNUAL_INCOME: E('Income', 'financial', 'implemented', 'select-medium', LABEL),
  ACCOUNT_BALANCE: E('Account balance', 'financial', 'implemented', 'select-medium', LABEL),
  TAX_AMOUNT: E('Tax amount', 'financial', 'implemented', 'suggest', LABEL),
  DEBT_AMOUNT: E('Debt amount', 'financial', 'implemented', 'select-medium', LABEL),
  CREDIT_SCORE: E('Credit score', 'financial', 'implemented', 'select-medium', `${LABEL}; range 300–900`),
  ASSET_VALUE: E('Asset value', 'financial', 'implemented', 'suggest', LABEL),
  CRYPTO_WALLET_ADDRESS: E('Crypto wallet address', 'financial', 'implemented', 'suggest', 'Bech32 checksum (bc1…); 0x… / legacy formats with label'),
  CRYPTO_PRIVATE_KEY: E('Crypto private key', 'financial', 'implemented', 'select-medium', 'Label + key format', { secret: true }),
  CRYPTO_SEED_PHRASE: E('Wallet recovery phrase', 'financial', 'experimental', 'suggest', 'Label + 12/24 lowercase words', { secret: true, limits: 'No BIP-39 word-list validation.' }),

  // ---------------- medical ----------------
  PATIENT_NAME: E('Patient name', 'medical', 'implemented', 'select-medium', LABEL),
  PATIENT_ID: E('Patient ID', 'medical', 'implemented', 'select-medium', LABEL),
  MEDICAL_RECORD_NUMBER: E('Medical record number', 'medical', 'implemented', 'select-medium', LABEL),
  HEALTH_INSURANCE_ID: E('Health insurance ID', 'medical', 'implemented', 'select-medium', LABEL),
  ICD_CODE: E('Diagnosis code (ICD-10)', 'medical', 'implemented', 'select-medium', 'ICD-10 format + label (required)'),
  BLOOD_TYPE: E('Blood type', 'medical', 'implemented', 'select-medium', `${LABEL}; ABO/Rh values`),
  MEDICAL_APPOINTMENT_DATE: E('Appointment date', 'medical', 'implemented', 'select-medium', LABEL),
  MEDICAL_DIAGNOSIS: E('Diagnosis', 'medical', 'experimental', 'suggest', 'Label + free text', { limits: 'Only explicitly labelled fields; no medical language understanding.' }),
  MEDICATION: E('Medication', 'medical', 'experimental', 'suggest', 'Label + free text'),
  MEDICATION_DOSAGE: E('Dosage', 'medical', 'experimental', 'suggest', 'Label + dose pattern'),
  LAB_RESULT: E('Lab result', 'medical', 'manual', 'suggest', MANUAL),
  TREATMENT_INFORMATION: E('Treatment information', 'medical', 'manual', 'suggest', MANUAL),
  DISABILITY_INFORMATION: E('Disability information', 'medical', 'manual', 'suggest', MANUAL),
  GENETIC_INFORMATION: E('Genetic information', 'medical', 'manual', 'suggest', MANUAL),

  // ---------------- employment / education ----------------
  EMPLOYEE_ID: E('Employee ID', 'employment', 'implemented', 'select-medium', LABEL),
  STUDENT_ID: E('Student ID', 'employment', 'implemented', 'select-medium', LABEL),
  EMPLOYMENT_DATE: E('Employment date', 'employment', 'implemented', 'suggest', LABEL),
  EMPLOYMENT_CONTRACT_ID: E('Employment contract ID', 'employment', 'implemented', 'select-medium', LABEL),
  GPA: E('GPA', 'employment', 'implemented', 'select-medium', LABEL),
  DIPLOMA_NUMBER: E('Diploma number', 'employment', 'implemented', 'select-medium', LABEL),
  CERTIFICATE_NUMBER: E('Certificate number', 'employment', 'implemented', 'select-medium', LABEL),
  EMPLOYER: E('Employer', 'employment', 'experimental', 'suggest', 'Label + free text'),
  JOB_TITLE: E('Job title', 'employment', 'experimental', 'suggest', 'Label + free text'),
  EDUCATIONAL_INSTITUTION: E('School or university', 'employment', 'experimental', 'suggest', 'Label + free text'),
  ACADEMIC_GRADE: E('Academic grade', 'employment', 'manual', 'suggest', MANUAL),
  PERFORMANCE_REVIEW_INFORMATION: E('Performance review', 'employment', 'manual', 'suggest', MANUAL),

  // ---------------- digital / credentials ----------------
  IPV4_ADDRESS: E('IPv4 address', 'digital', 'implemented', 'suggest', 'Dotted quad with octet validation; context'),
  IPV6_ADDRESS: E('IPv6 address', 'digital', 'implemented', 'suggest', 'RFC 4291 text forms with structural validation'),
  MAC_ADDRESS: E('MAC address', 'digital', 'implemented', 'suggest', 'Colon/dash/dot forms'),
  UUID: E('UUID', 'digital', 'implemented', 'suggest', 'RFC 9562 text form'),
  IMEI: E('IMEI', 'digital', 'implemented', 'select-medium', '15 digits + Luhn + label'),
  IMSI: E('IMSI', 'digital', 'implemented', 'select-medium', LABEL),
  DEVICE_SERIAL_NUMBER: E('Device serial number', 'digital', 'implemented', 'select-medium', LABEL),
  PASSWORD: E('Password', 'digital', 'implemented', 'select-medium', 'Label (form or key=value)', { secret: true }),
  PIN_CODE: E('PIN', 'digital', 'implemented', 'select-medium', LABEL, { secret: true }),
  OTP_CODE: E('One-time code', 'digital', 'implemented', 'select-medium', LABEL, { secret: true }),
  MFA_RECOVERY_CODE: E('Recovery code', 'digital', 'implemented', 'select-medium', 'Label + code list', { secret: true }),
  API_KEY: E('API key', 'digital', 'implemented', 'select-medium', 'Provider formats (AWS, GitHub, GitLab, OpenAI, Anthropic, Stripe, Slack, Google, npm, SendGrid, Twilio, …); key=value with entropy', { secret: true }),
  ACCESS_TOKEN: E('Access token', 'digital', 'implemented', 'select-medium', 'Provider formats; token labels; URL token parameters', { secret: true }),
  REFRESH_TOKEN: E('Refresh token', 'digital', 'implemented', 'select-medium', LABEL, { secret: true }),
  JWT_TOKEN: E('JSON Web Token', 'digital', 'implemented', 'select-medium', 'Three base64url parts; header decodes to JSON with "alg"', { secret: true }),
  SESSION_ID: E('Session ID', 'digital', 'implemented', 'select-medium', 'Label / cookie name', { secret: true }),
  AUTH_COOKIE: E('Authentication cookie', 'digital', 'implemented', 'select-medium', 'Cookie header with session-like names', { secret: true }),
  AUTHORIZATION_HEADER: E('Authorization header', 'digital', 'implemented', 'select-medium', 'Bearer / Basic credentials', { secret: true }),
  SSH_PRIVATE_KEY: E('SSH private key', 'digital', 'implemented', 'select-medium', 'BEGIN/END OPENSSH PRIVATE KEY block (whole block)', { secret: true }),
  PEM_PRIVATE_KEY: E('Private key', 'digital', 'implemented', 'select-medium', 'BEGIN/END … PRIVATE KEY block (whole block)', { secret: true }),
  DATABASE_CONNECTION_STRING: E('Connection string with credentials', 'digital', 'implemented', 'select-medium', 'scheme://user:password@host; key=value connection strings', { secret: true }),
  INTERNAL_URL: E('Internal URL', 'digital', 'implemented', 'select-medium', 'URL with private/internal host'),
  INTERNAL_HOSTNAME: E('Internal hostname', 'digital', 'implemented', 'suggest', '*.internal/.corp/.local/.lan/.intranet hostnames'),
  INFRASTRUCTURE_IDENTIFIER: E('Cloud resource identifier', 'digital', 'implemented', 'suggest', 'AWS ARN with account ID; account-ID labels'),

  // ---------------- commercial / legal ----------------
  CONTRACT_NUMBER: E('Contract number', 'commercial', 'implemented', 'select-medium', LABEL),
  COURT_CASE_NUMBER: E('Court case number', 'commercial', 'implemented', 'select-medium', LABEL),
  CUSTOMER_ID: E('Customer ID', 'commercial', 'implemented', 'select-medium', LABEL),
  CUSTOMER_NAME: E('Customer name', 'commercial', 'implemented', 'select-medium', LABEL),
  INVOICE_NUMBER: E('Invoice number', 'commercial', 'implemented', 'suggest', LABEL),
  ORDER_NUMBER: E('Order number', 'commercial', 'implemented', 'suggest', LABEL),
  CONFIDENTIAL_MARKING: E('Confidentiality marking', 'commercial', 'implemented', 'suggest', 'Marking phrases (e.g. "Strictly confidential")'),
  CONTRACT_PARTY: E('Contract party', 'commercial', 'manual', 'suggest', MANUAL),
  CONFIDENTIAL_PRICING: E('Confidential pricing', 'commercial', 'manual', 'suggest', MANUAL),
  INTERNAL_DOCUMENT_IDENTIFIER: E('Internal document ID', 'commercial', 'manual', 'suggest', MANUAL),
  SOURCE_CODE: E('Source code', 'commercial', 'manual', 'suggest', MANUAL),
  INTELLECTUAL_PROPERTY_REFERENCE: E('IP reference', 'commercial', 'manual', 'suggest', MANUAL),

  // ---------------- transport / travel ----------------
  VIN: E('Vehicle identification number', 'transport', 'implemented', 'select-medium', '17 chars, ISO 3779 alphabet + check digit; label'),
  LICENSE_PLATE: E('Licence plate', 'transport', 'implemented', 'select-medium', LABEL),
  BOOKING_REFERENCE: E('Booking reference', 'transport', 'implemented', 'select-medium', LABEL),
  TICKET_NUMBER: E('Ticket number', 'transport', 'implemented', 'select-medium', LABEL),
  LOYALTY_ACCOUNT_NUMBER: E('Loyalty number', 'transport', 'implemented', 'select-medium', LABEL),
  TRAVEL_DOCUMENT_NUMBER: E('Travel document number', 'transport', 'implemented', 'select-medium', LABEL),
  TRAVEL_DATE: E('Travel date', 'transport', 'implemented', 'suggest', LABEL),

  // ---------------- special categories (manual only) ----------------
  RELIGIOUS_INFORMATION: E('Religious information', 'personal', 'manual', 'suggest', MANUAL),
  POLITICAL_INFORMATION: E('Political information', 'personal', 'manual', 'suggest', MANUAL),
  TRADE_UNION_INFORMATION: E('Trade union information', 'personal', 'manual', 'suggest', MANUAL),
  ETHNIC_INFORMATION: E('Ethnic information', 'personal', 'manual', 'suggest', MANUAL),
  SEXUAL_ORIENTATION_INFORMATION: E('Sexual orientation information', 'personal', 'manual', 'suggest', MANUAL),
  IMMIGRATION_STATUS: E('Immigration status', 'government', 'manual', 'suggest', MANUAL),
  MINOR_INFORMATION: E("Minor's information", 'personal', 'manual', 'suggest', MANUAL),
  PRIVATE_COMMUNICATION: E('Private communication', 'personal', 'manual', 'suggest', MANUAL),
  CRIMINAL_RECORD_INFORMATION: E('Criminal record information', 'personal', 'manual', 'suggest', MANUAL),

  // ---------------- visual ----------------
  QR_CODE: E('QR code', 'visual', 'implemented', 'select-medium', 'Local zxing-cpp (WASM) reader; whole code region'),
  BARCODE: E('Barcode', 'visual', 'implemented', 'select-medium', 'Local zxing-cpp reader (1D formats)'),
  PDF417_BARCODE: E('PDF417 barcode', 'visual', 'implemented', 'select-medium', 'Local zxing-cpp reader'),
  DATA_MATRIX: E('Data Matrix code', 'visual', 'implemented', 'select-medium', 'Local zxing-cpp reader'),
  FACE: E('Face', 'visual', 'deferred', 'suggest', 'Not available; draw a box', { limits: 'No local face-detection model is bundled.' }),
  ID_PHOTO: E('ID photo', 'visual', 'deferred', 'suggest', 'Not available; draw a box'),
  HANDWRITTEN_SIGNATURE: E('Signature', 'visual', 'deferred', 'suggest', 'Not available; draw a box'),
  STAMP: E('Stamp', 'visual', 'deferred', 'suggest', 'Not available; draw a box'),
  HANDWRITTEN_TEXT: E('Handwriting', 'visual', 'deferred', 'suggest', 'Not available; draw a box'),

  // ---------------- custom ----------------
  CUSTOM_TEXT: E('Found text', 'custom', 'implemented', 'select-medium', 'Find & Redact (user search)'),
} as const satisfies Record<string, EntityInfo>;

export type EntityType = keyof typeof CATALOG;

export const ENTITY_TYPES = Object.keys(CATALOG) as EntityType[];

export function entityInfo(t: EntityType): EntityInfo {
  return CATALOG[t];
}

export const CATEGORY_ORDER: readonly SensitiveCategory[] = [
  'personal',
  'contact',
  'government',
  'financial',
  'medical',
  'employment',
  'digital',
  'commercial',
  'transport',
  'visual',
  'custom',
];

export const CATEGORY_NAME: Record<SensitiveCategory, string> = {
  personal: 'Personal details',
  contact: 'Contact information',
  government: 'Government identifiers',
  financial: 'Financial information',
  medical: 'Medical information',
  employment: 'Employment and education',
  digital: 'Digital credentials and network',
  commercial: 'Business and legal',
  transport: 'Travel and vehicles',
  visual: 'QR codes and barcodes',
  custom: 'Found with search',
};
