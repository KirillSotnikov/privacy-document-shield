/**
 * Classify decoded QR/barcode payloads WITHOUT showing or following them.
 * Only a category is surfaced ("web address", "Wi-Fi credentials", …); URLs are
 * never opened and payloads are never executed, stored or logged.
 */
export interface BarcodeContent {
  kind: string;
  /** Payload is itself a credential (Wi-Fi password, 2FA secret). */
  secret: boolean;
  /** Payload very likely identifies a person (vCard, licence, boarding pass). */
  personal: boolean;
}

export function classifyBarcodeText(raw: string): BarcodeContent {
  const t = raw.slice(0, 4096);
  const head = t.slice(0, 32).toUpperCase();
  if (head.startsWith('OTPAUTH://')) return { kind: 'two-factor setup secret', secret: true, personal: false };
  if (head.startsWith('WIFI:')) return { kind: 'Wi-Fi network credentials', secret: /(^|;)P:[^;]/i.test(t), personal: false };
  if (head.startsWith('BEGIN:VCARD') || head.startsWith('MECARD:')) return { kind: 'contact card', secret: false, personal: true };
  if (t.startsWith('@') && /ANSI \d{6}/.test(t.slice(0, 40))) return { kind: "driver's licence data (AAMVA)", secret: false, personal: true };
  if (/^M[1-4][A-Z/ ]{2,20}/.test(t) && t.length >= 58) return { kind: 'boarding pass data', secret: false, personal: true };
  if (head.startsWith('BCD\n') || head.startsWith('BCD\r\n')) return { kind: 'payment (SEPA transfer) details', secret: false, personal: true };
  if (/^(BITCOIN|ETHEREUM|LIGHTNING):/.test(head)) return { kind: 'cryptocurrency payment request', secret: false, personal: true };
  if (head.startsWith('MAILTO:') || head.startsWith('MATMSG:')) return { kind: 'email address', secret: false, personal: true };
  if (head.startsWith('TEL:') || head.startsWith('SMSTO:') || head.startsWith('SMS:')) return { kind: 'phone number', secret: false, personal: true };
  if (head.startsWith('GEO:')) return { kind: 'location', secret: false, personal: true };
  if (/^(HTTPS?:\/\/|WWW\.)/.test(head)) return { kind: 'web address', secret: false, personal: false };
  if (/^\d{6,}$/.test(t.trim())) return { kind: 'number', secret: false, personal: false };
  return { kind: 'text', secret: false, personal: false };
}
