/**
 * Validators keyed by entity type, used for labelled values (layout analyzer).
 * `undefined` = no structural check exists (or a failed check proves nothing,
 * e.g. VINs outside North America need not carry a check digit).
 */
import type { EntityType } from '../catalog';
import * as V from '../validators';

type Check = { name: string; run: (value: string) => boolean | undefined };

const digits = V.digitsOnly;
const compactUpper = (s: string) => s.replace(/[\s-]/g, '').toUpperCase();

export const ENTITY_VALIDATORS: Partial<Record<EntityType, Check>> = {
  US_SSN: { name: 'SSA number rules', run: (v) => V.ssnValid(digits(v)) },
  US_ITIN: { name: 'ITIN number ranges', run: (v) => V.itinValid(digits(v)) },
  US_EIN: { name: 'EIN prefix', run: (v) => V.einValid(digits(v)) },
  CREDIT_CARD_NUMBER: { name: 'Luhn checksum', run: (v) => V.luhn(digits(v)) },
  IBAN: { name: 'IBAN checksum', run: (v) => V.ibanValid(v) },
  SWIFT_BIC: { name: 'BIC structure', run: (v) => V.bicValid(compactUpper(v)) },
  US_ROUTING_NUMBER: { name: 'ABA checksum', run: (v) => V.abaValid(digits(v)) },
  VIN: { name: 'VIN check digit', run: (v) => (V.vinCheckDigitOk(compactUpper(v)) ? true : undefined) },
  IMEI: { name: 'Luhn checksum', run: (v) => V.luhn(digits(v)) },
  PL_PESEL: { name: 'PESEL checksum', run: (v) => V.peselValid(digits(v)) },
  PL_NIP: { name: 'NIP checksum', run: (v) => V.nipValid(digits(v)) },
  PL_REGON: { name: 'REGON checksum', run: (v) => V.regonValid(digits(v)) },
  PL_ID_CARD_NUMBER: { name: 'ID card check digit', run: (v) => V.plIdCardValid(compactUpper(v)) },
  UA_TAX_ID: { name: 'RNOKPP checksum', run: (v) => V.uaTaxIdValid(digits(v)) },
  UA_UNZR: { name: 'UNZR date', run: (v) => V.unzrDateOk(v.replace(/\s/g, '')) },
  CA_SIN: { name: 'SIN checksum', run: (v) => V.sinValid(digits(v)) },
  UK_NINO: { name: 'NINO prefix rules', run: (v) => V.ninoValid(v) },
  DE_TAX_ID: { name: 'Steuer-ID checksum', run: (v) => V.deTaxIdValid(digits(v)) },
  ICD_CODE: { name: 'ICD-10 structure', run: (v) => V.icd10Format(v.trim().toUpperCase()) },
};

export function validateEntity(entity: EntityType, value: string): { result?: 'pass' | 'fail'; name?: string } {
  const c = ENTITY_VALIDATORS[entity];
  if (!c) return {};
  const r = c.run(value);
  return r === undefined ? {} : { result: r ? 'pass' : 'fail', name: c.name };
}
