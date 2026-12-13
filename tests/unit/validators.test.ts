/**
 * Validator test vectors. Valid examples are published specimens (ICAO 9303
 * "Utopia" specimens, ISO/ECBS IBAN examples, BIP-173/350 vectors, network
 * test card numbers) or synthetic values whose check digits were computed by
 * an independent Python reference script (scripts/benchmark/reference_vectors.py).
 * None of them identify a real person.
 */
import { describe, expect, it } from 'vitest';
import * as V from '../../src/modules/detection/validators';

describe('Luhn and payment cards', () => {
  it('accepts network test numbers and rejects single-digit errors', () => {
    expect(V.luhn('4111111111111111')).toBe(true);
    expect(V.luhn('378282246310005')).toBe(true);
    expect(V.luhn('5555555555554444')).toBe(true);
    expect(V.luhn('4111111111111112')).toBe(false);
    expect(V.luhn('41111111a1111111')).toBe(false);
  });
  it('recognises issuer prefixes with lengths', () => {
    expect(V.cardBrand('4111111111111111')).toBe('Visa');
    expect(V.cardBrand('5555555555554444')).toBe('Mastercard');
    expect(V.cardBrand('2221000000000009')).toBe('Mastercard');
    expect(V.cardBrand('378282246310005')).toBe('American Express');
    expect(V.cardBrand('6011111111111117')).toBe('Discover');
    expect(V.cardBrand('1234567812345670')).toBeNull();
    expect(V.cardBrand('41111111111111')).toBeNull(); // Visa needs 13/16/19 digits
  });
});

describe('IBAN / BIC / ABA', () => {
  it('validates IBAN mod-97 and per-country length', () => {
    expect(V.ibanValid('DE89 3704 0044 0532 0130 00')).toBe(true);
    expect(V.ibanValid('GB82WEST12345698765432')).toBe(true);
    expect(V.ibanValid('GB82WEST12345698765433')).toBe(false);
    expect(V.ibanValid('DE89370400440532013')).toBe(false); // wrong length
    expect(V.ibanValid('XX89370400440532013000')).toBe(false); // unknown country
  });
  it('checks BIC structure with an ISO country', () => {
    expect(V.bicValid('DEUTDEFF')).toBe(true);
    expect(V.bicValid('DEUTDEFF500')).toBe(true);
    expect(V.bicValid('CONTRACT')).toBe(false);
    expect(V.bicValid('DEUTD3FF')).toBe(false);
  });
  it('checks ABA 3-7-1 checksum and Federal Reserve prefix', () => {
    expect(V.abaValid('011000015')).toBe(true);
    expect(V.abaValid('011000016')).toBe(false);
    expect(V.abaValid('500000005')).toBe(false); // prefix 50 not assigned
  });
});

describe('US identifiers', () => {
  it('applies SSA structural rules', () => {
    expect(V.ssnValid('123456789')).toBe(true);
    expect(V.ssnValid('000456789')).toBe(false);
    expect(V.ssnValid('666456789')).toBe(false);
    expect(V.ssnValid('912456789')).toBe(false);
    expect(V.ssnValid('123006789')).toBe(false);
    expect(V.ssnValid('123450000')).toBe(false);
    expect(V.ssnValid('078051120')).toBe(false); // advertising number
  });
  it('applies ITIN group ranges and EIN prefixes', () => {
    expect(V.itinValid('912701234')).toBe(true);
    expect(V.itinValid('912691234')).toBe(false);
    expect(V.itinValid('812701234')).toBe(false);
    expect(V.einValid('121234567')).toBe(true);
    expect(V.einValid('071234567')).toBe(false);
  });
});

describe('ICAO 9303 MRZ', () => {
  it('validates the TD3 passport specimen', () => {
    const r = V.validateMrz(['P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', 'L898902C36UTO7408122F1204159ZE184226B<<<<<10']);
    expect(r).toMatchObject({ format: 'TD3', checks: 5, passed: 5 });
  });
  it('validates the TD1 ID-card specimen', () => {
    const r = V.validateMrz(['I<UTOD231458907<<<<<<<<<<<<<<<', '7408122F1204159UTO<<<<<<<<<<<6', 'ERIKSSON<<ANNA<MARIA<<<<<<<<<<']);
    expect(r).toMatchObject({ format: 'TD1', checks: 4, passed: 4 });
  });
  it('counts failed check digits (OCR error) and rejects other shapes', () => {
    const r = V.validateMrz(['P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', 'L898902C37UTO7408122F1204159ZE184226B<<<<<10']);
    expect(r!.passed).toBeLessThan(5);
    expect(V.validateMrz(['ABC', 'DEF'])).toBeNull();
    expect(V.mrzCheckDigit('L898902C3')).toBe(6);
  });
});

describe('VIN', () => {
  it('checks format and the North-American check digit', () => {
    expect(V.vinCheckDigitOk('1M8GDM9AXKP042788')).toBe(true);
    expect(V.vinCheckDigitOk('1M8GDM9A1KP042788')).toBe(false);
    expect(V.vinFormat('1M8GDM9AXKP04278O')).toBe(false); // O not allowed
    expect(V.vinFormat('11111111111111111')).toBe(false); // needs letters
  });
});

describe('Poland', () => {
  it('PESEL checksum and birth date', () => {
    expect(V.peselValid('44051401359')).toBe(true);
    expect(V.peselValid('44051401358')).toBe(false);
    expect(V.peselValid('44133101354')).toBe(false); // month 13
  });
  it('NIP, REGON and ID card', () => {
    expect(V.nipValid('1234563218')).toBe(true);
    expect(V.nipValid('1234563219')).toBe(false);
    expect(V.regonValid('123456785')).toBe(true);
    expect(V.regonValid('123456786')).toBe(false);
    expect(V.plIdCardValid('ABA300000')).toBe(true);
    expect(V.plIdCardValid('ABA400000')).toBe(false);
  });
});

describe('Ukraine, Canada, UK, Germany', () => {
  it('RNOKPP and UNZR', () => {
    expect(V.uaTaxIdValid('3184710691')).toBe(true);
    expect(V.uaTaxIdValid('3184710692')).toBe(false);
    expect(V.unzrDateOk('19900101-00122')).toBe(true);
    expect(V.unzrCheckOk('19900101-00122')).toBe(true);
    expect(V.unzrDateOk('19901301-00122')).toBe(false);
  });
  it('SIN, NINO and Steuer-ID', () => {
    expect(V.sinValid('130692544')).toBe(true);
    expect(V.sinValid('130692545')).toBe(false);
    expect(V.sinValid('046454286')).toBe(false); // CRA documentation example: Luhn-valid, but 0 is not an issued first digit
    expect(V.luhn('046454286')).toBe(true);
    expect(V.ninoValid('AB 12 34 56 C')).toBe(true);
    expect(V.ninoValid('QQ123456C')).toBe(false); // QQ is HMRC's reserved example prefix
    expect(V.ninoValid('BG123456A')).toBe(false);
    expect(V.ninoValid('AB123456E')).toBe(false);
    expect(V.deTaxIdValid('86095742719')).toBe(true);
    expect(V.deTaxIdValid('86095742718')).toBe(false);
    expect(V.deTaxIdValid('12345678901')).toBe(false); // no repeated digit
  });
});

describe('network and tokens', () => {
  it('IPv4 / IPv6', () => {
    expect(V.ipv4Valid('192.168.1.10')).toBe(true);
    expect(V.ipv4Valid('256.1.1.1')).toBe(false);
    expect(V.ipv4Valid('01.2.3.4')).toBe(false);
    expect(V.isPrivateIpv4('10.0.0.1')).toBe(true);
    expect(V.isPrivateIpv4('8.8.8.8')).toBe(false);
    expect(V.ipv6Valid('2001:db8::1')).toBe(true);
    expect(V.ipv6Valid('2001:0db8:0000:0000:0000:ff00:0042:8329')).toBe(true);
    expect(V.ipv6Valid('::ffff:192.0.2.1')).toBe(true);
    expect(V.ipv6Valid('12:30:45')).toBe(false);
    expect(V.ipv6Valid('1::2::3')).toBe(false);
  });
  it('JWT structure', () => {
    const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const tok = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'synthetic-user' })}.c2lnbmF0dXJl`;
    expect(V.jwtValid(tok)).toBe(true);
    expect(V.jwtValid(`${b64({ typ: 'JWT' })}.${b64({ sub: 'x' })}.sig`)).toBe(false);
    expect(V.jwtValid('eyJhbGciOi.notjson.sig')).toBe(false);
  });
  it('Bech32 / Bech32m (BIP-173 / BIP-350 vectors)', () => {
    expect(V.bech32Valid('BC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KV8F3T4')).toBe(true);
    expect(V.bech32Valid('bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0')).toBe(true);
    expect(V.bech32Valid('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5')).toBe(false);
  });
  it('entropy and calendar dates', () => {
    expect(V.entropy('aaaa')).toBe(0);
    expect(V.entropy('abcd')).toBe(2);
    expect(V.isCalendarDate(2024, 2, 29)).toBe(true);
    expect(V.isCalendarDate(2023, 2, 29)).toBe(false);
    expect(V.icd10Format('E11.9')).toBe(true);
    expect(V.icd10Format('U07.1')).toBe(false);
  });
});
