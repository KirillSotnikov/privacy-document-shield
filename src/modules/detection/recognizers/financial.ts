/** Financial identifiers (payment cards, IBAN, BIC, ABA, crypto addresses). */
import { patternRecognizer } from '../engine/pattern';
import * as V from '../validators';

export const paymentCard = patternRecognizer({
  id: 'fin.payment-card',
  description: 'Payment card number (13–19 digits, Luhn checksum, known issuer prefix)',
  entity: 'CREDIT_CARD_NUMBER',
  re: /(?<![\d-])\d(?:[ -]?\d){12,18}(?![\d-])/,
  base: 0.75,
  format: 'Card number format',
  validationName: 'Luhn checksum',
  repair: true,
  negative: /\b(?:order|tracking|invoice|isbn|serial|imei|reference|ref\.?|phone|routing)\b/,
  validate: (v) => {
    const digits = V.digitsOnly(v);
    if (digits.length < 13 || digits.length > 19) return 'drop';
    // Separators must be consistent groups (4-4-4-4, 4-6-5, ...), not random spacing.
    if (/[ -]/.test(v) && !/^\d{4}([ -])\d{4,6}\1\d{4,5}(?:\1\d{1,4})?$/.test(v)) return 'drop';
    if (!V.luhn(digits)) return { validation: 'fail', requireContext: true };
    const brand = V.cardBrand(digits);
    if (!brand) return { validation: 'pass', requireContext: true };
    return { validation: 'pass', evidence: `Card number format (${brand} issuer prefix)` };
  },
});

export const iban = patternRecognizer({
  id: 'fin.iban',
  description: 'IBAN (ISO 13616: country length table and mod-97 checksum)',
  entity: 'IBAN',
  re: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/,
  base: 0.75,
  format: 'IBAN format',
  validationName: 'IBAN mod-97 checksum',
  validate: (v) => {
    const len = V.IBAN_LENGTH[v.slice(0, 2)];
    if (!len) return 'drop';
    // Trim to the registered length for the country (the pattern may run into a following code).
    let n = 0;
    let end = 0;
    for (let i = 0; i < v.length && n < len; i++) {
      if (v[i] === ' ') continue;
      n++;
      end = i + 1;
    }
    if (n !== len) return 'drop';
    return V.ibanValid(v.slice(0, end)) ? { validation: 'pass', start: 0, end } : { validation: 'fail', requireContext: true, start: 0, end };
  },
});

export const bic = patternRecognizer({
  id: 'fin.bic',
  description: 'SWIFT/BIC code (ISO 9362 structure); requires a label',
  entity: 'SWIFT_BIC',
  re: /\b[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?\b/,
  base: 0.5,
  requireContext: true,
  format: 'BIC format',
  validationName: 'BIC structure',
  validate: (v) => (V.bicValid(v) ? 'pass' : 'drop'),
});

export const abaRouting = patternRecognizer({
  id: 'us.aba-routing',
  description: 'US ABA routing number (9 digits, 3-7-1 checksum, Federal Reserve prefix); requires a label',
  entity: 'US_ROUTING_NUMBER',
  re: /(?<![\d-])\d{9}(?![\d-])/,
  base: 0.5,
  requireContext: true,
  format: '9-digit number',
  validationName: 'ABA checksum',
  countries: ['US'],
  validate: (v) => (V.abaValid(v) ? 'pass' : 'drop'),
});

export const btcBech32 = patternRecognizer({
  id: 'fin.btc-bech32',
  description: 'Bitcoin SegWit address (Bech32/Bech32m checksum, BIP-173/350)',
  entity: 'CRYPTO_WALLET_ADDRESS',
  re: /\b(?:bc|tb|BC|TB)1[ac-hj-np-zAC-HJ-NP-Z02-9]{11,71}\b/,
  base: 0.75,
  format: 'Bech32 address format',
  validationName: 'Bech32 checksum',
  label: 'Bitcoin address',
  validate: (v) => (V.bech32Valid(v) ? 'pass' : 'drop'),
});

export const ethAddress = patternRecognizer({
  id: 'fin.eth-address',
  description: 'Ethereum-style address (0x + 40 hex). EIP-55 checksum is not verified.',
  entity: 'CRYPTO_WALLET_ADDRESS',
  re: /\b0x[a-fA-F0-9]{40}\b/,
  base: 0.7,
  format: '0x + 40 hexadecimal characters',
  label: 'Ethereum address',
});

export const btcBase58 = patternRecognizer({
  id: 'fin.btc-base58',
  description: 'Legacy Bitcoin address (Base58, 1… or 3…); checksum not verified, requires a label',
  entity: 'CRYPTO_WALLET_ADDRESS',
  re: /\b[13][a-km-zA-HJ-NP-Z1-9]{25,34}\b/,
  base: 0.5,
  requireContext: true,
  format: 'Base58 address format',
  label: 'Bitcoin address',
});

export const cryptoWif = patternRecognizer({
  id: 'fin.crypto-wif',
  description: 'Wallet private key in WIF (Base58, 51–52 chars); requires a label',
  entity: 'CRYPTO_PRIVATE_KEY',
  contextEntities: ['CRYPTO_PRIVATE_KEY', 'API_KEY', 'CRYPTO_WALLET_ADDRESS'],
  re: /\b[5KL][1-9A-HJ-NP-Za-km-z]{50,51}\b/,
  base: 0.6,
  requireContext: true,
  format: 'WIF private key format',
});

export const financialRecognizers = [paymentCard, iban, bic, abaRouting, btcBech32, ethAddress, btcBase58, cryptoWif];
