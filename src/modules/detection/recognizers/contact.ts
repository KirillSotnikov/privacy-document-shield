/** Contact and personal-detail pattern recognizers (format references: RECOGNIZER_REFERENCES.md). */
import { patternRecognizer } from '../engine/pattern';
import { isCalendarDate } from '../validators';

const US_STATES =
  'AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|PR|GU|VI';

export const email = patternRecognizer({
  id: 'contact.email',
  description: 'Email address (RFC 5321 practical subset: ASCII local part, dotted domain, alphabetic TLD)',
  entity: 'EMAIL_ADDRESS',
  re: /(?<![A-Za-z0-9._%+-])([A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.){1,8}[A-Za-z]{2,24})(?![A-Za-z0-9-])/,
  group: 1,
  base: 0.9,
  format: 'Email address format',
  validate: (v) => {
    const local = v.slice(0, v.indexOf('@'));
    return local.includes('..') || local.endsWith('.') || v.length > 254 ? 'drop' : undefined;
  },
});

/**
 * OCR frequently inserts a space next to "@" ("name @example.com"). Accepted only
 * when both sides are e-mail shaped and the domain has a dot; recorded as an OCR
 * repair (lower confidence). The suggestion covers the whole span.
 */
export const emailOcrSpaced = patternRecognizer({
  id: 'contact.email-ocr-spaced',
  description: 'Email address split by OCR around "@" (one space on either side)',
  entity: 'EMAIL_ADDRESS',
  re: /(?<![A-Za-z0-9._%+-])([A-Za-z0-9][A-Za-z0-9._%+-]{0,63}(?: @ ?|@ )(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.){1,8}[A-Za-z]{2,24})(?![A-Za-z0-9-])/,
  group: 1,
  base: 0.9,
  format: 'Email address format (OCR spacing)',
  validate: (v) => {
    const at = v.indexOf('@');
    const local = v.slice(0, at).trim();
    return local.includes('..') || local.endsWith('.') || v.length > 254 ? 'drop' : { repaired: 'A space next to "@" was ignored (likely OCR error)' };
  },
});

export const phoneNanp = patternRecognizer({
  id: 'contact.phone-nanp',
  description: 'North American phone number (NANP: area code and exchange 2–9xx), formatted or with a label',
  entity: 'PHONE_NUMBER',
  reclassify: ['FAX_NUMBER', 'EMERGENCY_CONTACT'],
  re: /(?<![\d+])(?:\+?1[\s.-]?)?(?:\(([2-9]\d{2})\)[\s.-]?|([2-9]\d{2})([\s.-]?))([2-9]\d{2})[\s.-]?(\d{4})(?![\d-])/,
  base: 0.75,
  format: 'North American phone number format',
  negative: /\b(?:isbn|order|invoice|account|acct|routing|serial|tracking|ssn|social security)\b/,
  validate: (v, m) => {
    // Unformatted 10-digit runs are only phone numbers with a phone label.
    if (m[2] !== undefined && m[3] === '' && !/[\s.()-]/.test(v.replace(/^\+?1[\s.-]?/, ''))) return { requireContext: true, base: 0.6 };
    return undefined;
  },
});

export const phoneIntl = patternRecognizer({
  id: 'contact.phone-intl',
  description: 'International phone number in E.164 style (+country code, 8–15 digits)',
  entity: 'PHONE_NUMBER',
  reclassify: ['FAX_NUMBER', 'EMERGENCY_CONTACT'],
  re: /(?<![\w+])\+(?!1[\s.(-]?[2-9]\d{2}[\s.)-]*[2-9]\d{2}[\s.-]?\d{4}(?!\d))[1-9]\d{0,2}(?:[\s.-]?\(?\d{1,4}\)?){1,5}(?![\d])/,
  base: 0.75,
  format: 'International phone number format',
  validate: (v) => {
    const d = v.replace(/\D/g, '');
    return d.length >= 8 && d.length <= 15 ? undefined : 'drop';
  },
});

const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

export const date = patternRecognizer({
  id: 'personal.date',
  description: 'Calendar-validated date (ISO, numeric D/M/Y or M/D/Y, D.M.Y, written month)',
  entity: 'DATE',
  reclassify: ['DATE_OF_BIRTH', 'MEDICAL_APPOINTMENT_DATE', 'EMPLOYMENT_DATE', 'TRAVEL_DATE'],
  re: new RegExp(
    `(?<![\\d/.-])(?:(\\d{4})-(\\d{2})-(\\d{2})|(\\d{1,2})([/.-])(\\d{1,2})\\5(\\d{4})|(${MONTH})\\.?\\s(\\d{1,2}),?\\s(\\d{4})|(\\d{1,2})\\s(${MONTH})\\.?,?\\s(\\d{4}))(?![\\d/.-]?\\d)`,
    'i',
  ),
  base: 0.55,
  format: 'Date format',
  validationName: 'Calendar date check',
  validate: (_v, m) => {
    if (m[1]) return isCalendarDate(+m[1], +m[2]!, +m[3]!, 1800, 2199) ? 'pass' : 'drop';
    if (m[7]) {
      const a = +m[4]!, b = +m[6]!, y = +m[7];
      return isCalendarDate(y, a, b, 1800, 2199) || isCalendarDate(y, b, a, 1800, 2199) ? 'pass' : 'drop';
    }
    if (m[10]) return isCalendarDate(+m[10], MONTHS[m[8]!.slice(0, 3).toLowerCase()]!, +m[9]!, 1800, 2199) ? 'pass' : 'drop';
    if (m[13]) return isCalendarDate(+m[13], MONTHS[m[12]!.slice(0, 3).toLowerCase()]!, +m[11]!, 1800, 2199) ? 'pass' : 'drop';
    return 'drop';
  },
});

export const streetAddressUs = patternRecognizer({
  id: 'contact.street-address-us',
  description: 'US-style street address line (number + street name + street type, optional unit)',
  entity: 'STREET_ADDRESS',
  reclassify: ['HOME_ADDRESS', 'WORK_ADDRESS', 'MAILING_ADDRESS'],
  re: /\b\d{1,6}[A-Z]?\s(?:(?:[NSEW]|North|South|East|West)\.?\s)?(?:(?:[A-Z][a-z]{1,20}|\d{1,3}(?:st|nd|rd|th))\s){1,4}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct|Way|Place|Pl|Terrace|Ter|Circle|Cir|Parkway|Pkwy|Highway|Hwy|Square|Sq|Trail|Trl)\b\.?(?:,?\s(?:Apt|Apartment|Suite|Ste|Unit|Fl|Floor|#)\.?\s?#?[A-Za-z0-9-]{1,6}\b)?/,
  base: 0.75,
  format: 'Street address format (number, street name, street type)',
});

export const cityStateZip = patternRecognizer({
  id: 'contact.city-state-zip-us',
  description: 'US city, state abbreviation and ZIP code line',
  entity: 'STREET_ADDRESS',
  reclassify: ['HOME_ADDRESS', 'WORK_ADDRESS', 'MAILING_ADDRESS'],
  re: new RegExp(`\\b[A-Z][a-zA-Z.'-]{1,25}(?:\\s[A-Z][a-zA-Z.'-]{1,25}){0,3},\\s?(?:${US_STATES})\\s\\d{5}(?:-\\d{4})?\\b`),
  base: 0.7,
  format: 'City, state and ZIP code format',
});

export const gpsDecimal = patternRecognizer({
  id: 'contact.gps-decimal',
  description: 'Decimal latitude, longitude pair (≥ 4 decimals each)',
  entity: 'GPS_COORDINATES',
  re: /(?<![\d.])-?\d{1,2}\.\d{4,8},\s?-?\d{1,3}\.\d{4,8}(?![\d.])/,
  base: 0.6,
  format: 'Coordinate pair format',
  validate: (v) => {
    const [lat, lon] = v.split(',').map((x) => parseFloat(x));
    return Math.abs(lat!) <= 90 && Math.abs(lon!) <= 180 ? undefined : 'drop';
  },
});

export const gpsDms = patternRecognizer({
  id: 'contact.gps-dms',
  description: 'Degrees-minutes-seconds coordinate pair with hemispheres',
  entity: 'GPS_COORDINATES',
  re: /\b\d{1,2}°\s?\d{1,2}['′]\s?\d{1,2}(?:\.\d{1,4})?["″]?\s?[NS],?\s\d{1,3}°\s?\d{1,2}['′]\s?\d{1,2}(?:\.\d{1,4})?["″]?\s?[EW]\b/,
  base: 0.85,
  format: 'Degrees-minutes-seconds coordinate format',
});

const NOT_NAMES = new Set(
  'sir madam madame customer client applicant team colleague colleagues friend friends hiring manager valued member members patient all user users reader tenant tenants resident residents owner owners partner partners parent parents student students employee employees doctor sirs'.split(' '),
);

export const honorificName = patternRecognizer({
  id: 'personal.honorific-name',
  description: 'Name after an honorific or salutation (Mr, Mrs, Ms, Mx, Dr, Prof, Dear)',
  entity: 'PERSON_NAME',
  reclassify: ['PATIENT_NAME', 'CUSTOMER_NAME', 'FAMILY_MEMBER_NAME'],
  re: /\b(?:Dear\s(?:(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof)\.?\s)?|(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof)\.?\s)((?:[A-Z][a-z'’-]{1,20}\s){0,2}[A-Z][a-z'’-]{1,20})\b/,
  group: 1,
  base: 0.6,
  format: 'Name after an honorific or salutation',
  validate: (v) => (NOT_NAMES.has(v.split(/\s/)[0]!.toLowerCase()) ? 'drop' : undefined),
});

export const contactRecognizers = [email, emailOcrSpaced, phoneNanp, phoneIntl, date, streetAddressUs, cityStateZip, gpsDecimal, gpsDms, honorificName];
