/**
 * Digital credentials, network identifiers and infrastructure details.
 * Provider token formats come from each provider's public documentation
 * (RECOGNIZER_REFERENCES.md). Detected credentials are NEVER verified against
 * the provider — format only. URLs are never opened.
 */
import type { EntityType } from '../catalog';
import { ev, type RawFinding, type Recognizer } from '../engine/core';
import { patternRecognizer, type PatternSpec } from '../engine/pattern';
import type { Span, TextPage } from '../text/textPage';
import * as V from '../validators';

const token = (id: string, label: string, entity: EntityType, re: RegExp, extra: Partial<PatternSpec> = {}) =>
  patternRecognizer({
    id: `secret.${id}`,
    description: `${label} (documented token prefix and length)`,
    entity,
    re,
    base: 0.85,
    format: `${label} format`,
    label,
    ...extra,
  });

export const providerTokens = [
  token('aws-access-key', 'AWS access key ID', 'API_KEY', /\b(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}\b/),
  token('github', 'GitHub token', 'ACCESS_TOKEN', /\bgh[pousr]_[A-Za-z0-9]{36,255}\b/),
  token('github-fine-grained', 'GitHub fine-grained token', 'ACCESS_TOKEN', /\bgithub_pat_[A-Za-z0-9_]{22,255}\b/),
  token('gitlab', 'GitLab token', 'ACCESS_TOKEN', /\bglpat-[A-Za-z0-9_-]{20,64}\b/),
  token('openai', 'OpenAI API key', 'API_KEY', /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,250}\b|\bsk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}\b/),
  token('anthropic', 'Anthropic API key', 'API_KEY', /\bsk-ant-(?:api|admin)\d{2}-[A-Za-z0-9_-]{20,200}\b/),
  token('stripe', 'Stripe secret key', 'API_KEY', /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,99}\b/),
  token('slack', 'Slack token', 'ACCESS_TOKEN', /\bxox[abposr]-[A-Za-z0-9-]{10,250}\b/),
  token('slack-webhook', 'Slack webhook URL', 'API_KEY', /\bhttps:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{6,12}\/B[A-Z0-9]{6,12}\/[A-Za-z0-9]{20,32}\b/),
  token('google-api', 'Google API key', 'API_KEY', /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/),
  token('npm', 'npm access token', 'ACCESS_TOKEN', /\bnpm_[A-Za-z0-9]{36}\b/),
  token('sendgrid', 'SendGrid API key', 'API_KEY', /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/),
  token('telegram-bot', 'Telegram bot token', 'ACCESS_TOKEN', /(?<![\d])\d{8,10}:AA[A-Za-z0-9_-]{33}(?![A-Za-z0-9_-])/, { base: 0.8 }),
  token('twilio', 'Twilio API key', 'API_KEY', /\bSK[0-9a-fA-F]{32}\b/, { base: 0.5, requireContext: true, contextEntities: ['API_KEY', 'ACCESS_TOKEN'] }),
];

export const jwt = patternRecognizer({
  id: 'secret.jwt',
  description: 'JSON Web Token (three base64url parts; header decodes to JSON with "alg"; undecodable OCR text with the JWT shape is kept at lower confidence)',
  entity: 'JWT_TOKEN',
  re: /\beyJ[A-Za-z0-9_-]{8,2000}\.eyJ[A-Za-z0-9_-]{8,4000}\.[A-Za-z0-9_-]{0,2000}/,
  base: 0.8,
  // A credential label ("token", "session", "Authorization") supports a JWT rather than conflicting with it.
  contextEntities: ['JWT_TOKEN', 'ACCESS_TOKEN', 'REFRESH_TOKEN', 'SESSION_ID', 'AUTH_COOKIE', 'API_KEY', 'AUTHORIZATION_HEADER'],
  format: 'JWT structure',
  validationName: 'JWT header check',
  // Header and payload both start with "eyJ" (base64url of '{"'), a strong structural signal.
  // OCR often corrupts characters so the parts no longer decode: keep the finding at reduced
  // confidence (validation failed) when the signature part is substantial, otherwise drop it.
  validate: (v) => {
    if (V.jwtValid(v)) return 'pass';
    const [h, pl, sig] = v.split('.');
    return (h?.length ?? 0) >= 16 && (pl?.length ?? 0) >= 12 && (sig?.length ?? 0) >= 16 ? 'fail' : 'drop';
  },
});

export const authHeader = patternRecognizer({
  id: 'secret.authorization-header',
  description: 'HTTP Authorization header credentials (Bearer, Basic, Token)',
  entity: 'AUTHORIZATION_HEADER',
  re: /\bAuthorization:\s?(?:Bearer|Basic|Token|Digest)\s([A-Za-z0-9._~+/=-]{8,4000})/i,
  group: 1,
  base: 0.9,
  format: 'Authorization header',
});

export const bearer = patternRecognizer({
  id: 'secret.bearer',
  description: 'Bearer token outside an Authorization header',
  entity: 'ACCESS_TOKEN',
  re: /\bBearer\s([A-Za-z0-9._~+/-]{20,4000}=*)/,
  group: 1,
  base: 0.75,
  format: 'Bearer token',
});

export const sessionCookie = patternRecognizer({
  id: 'secret.session-cookie',
  description: 'Session identifiers in cookies or URLs (PHPSESSID, JSESSIONID, ASP.NET_SessionId, connect.sid, …)',
  entity: 'SESSION_ID',
  re: /\b(?:PHPSESSID|JSESSIONID|ASP\.NET_SessionId|sessionid|session_id|connect\.sid|_session|laravel_session|sid)=([A-Za-z0-9%._:-]{8,512})/i,
  group: 1,
  base: 0.82,
  format: 'Session cookie',
});

export const cookieHeader = patternRecognizer({
  id: 'secret.cookie-header',
  description: 'Cookie / Set-Cookie header values',
  entity: 'AUTH_COOKIE',
  re: /\b(?:Set-)?Cookie:\s?[A-Za-z0-9_.-]{1,64}=([^\s;]{8,1024})/i,
  group: 1,
  base: 0.8,
  format: 'Cookie header',
});

export const connectionString = patternRecognizer({
  id: 'secret.connection-string',
  description: 'Database / broker connection string with embedded credentials',
  entity: 'DATABASE_CONNECTION_STRING',
  re: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|mssql|sqlserver|oracle|jdbc:[a-z]{2,12}):\/\/[^\s:@/]{1,64}:[^\s@/]{1,128}@[^\s/]{1,255}[^\s]{0,200}/i,
  base: 0.92,
  format: 'Connection string with user:password@host',
});

export const urlCredentials = patternRecognizer({
  id: 'secret.url-credentials',
  description: 'Password embedded in a URL (scheme://user:password@host)',
  entity: 'PASSWORD',
  re: /\bhttps?:\/\/[^\s:@/]{1,64}:([^\s@/]{1,128})@[A-Za-z0-9.-]{1,253}/i,
  group: 1,
  base: 0.85,
  format: 'Credentials in URL',
  label: 'Password in URL',
});

const PLACEHOLDER = /^(?:\$\{.*\}|<.*>|\*+|x{3,}|\.{3,}|changeme|example|your[_-].*|null|none|true|false|undefined|\d{1,3})$/i;
const ENV_KEY: [RegExp, EntityType][] = [
  [/PASSWORD|PASSWD|PWD|PASSPHRASE/i, 'PASSWORD'],
  [/REFRESH_TOKEN/i, 'REFRESH_TOKEN'],
  [/TOKEN/i, 'ACCESS_TOKEN'],
  [/SECRET|API_?KEY|ACCESS_KEY|PRIVATE_KEY|CLIENT_KEY/i, 'API_KEY'],
];

export const envSecret = patternRecognizer({
  id: 'secret.key-value',
  description: 'Configuration assignment whose key names a secret (FOO_PASSWORD=…, api_key: …)',
  entity: 'API_KEY',
  emits: ['PASSWORD', 'ACCESS_TOKEN', 'REFRESH_TOKEN', 'JWT_TOKEN'],
  // Any credential label supports a secret-named value (the key itself already names it).
  contextEntities: ['API_KEY', 'PASSWORD', 'ACCESS_TOKEN', 'REFRESH_TOKEN', 'JWT_TOKEN', 'SESSION_ID', 'AUTH_COOKIE', 'AUTHORIZATION_HEADER'],
  re: /\b([A-Za-z0-9_.-]{0,40}(?:password|passwd|pwd|passphrase|secret|token|api_?key|access_?key|private_?key|client_?key)[A-Za-z0-9_.-]{0,40})["']?\s?[=:]\s?["']?([^\s"'#,;]{6,512})/i,
  group: 2,
  base: 0.78,
  format: 'Secret-named configuration value',
  validate: (v, m) => {
    if (PLACEHOLDER.test(v)) return 'drop';
    const key = m[1]!;
    let entity = ENV_KEY.find(([re]) => re.test(key))?.[1] ?? 'API_KEY';
    const h = V.entropy(v);
    // A whole-line assignment (KEY=value at the start of the line): the value is the rest of
    // the line, so OCR-inserted spaces must not leave fragments of the secret uncovered.
    const lineStart = /^\s*(?:export\s+|-\s+)?$/.test(m.input.slice(0, m.index));
    const valueStart = m.index + m[0].length - v.length;
    const rest = m.input.slice(valueStart + v.length);
    let end: number | undefined;
    if (lineStart && /^(?:\s[^\s#]{1,512}){1,8}\s*$/.test(rest)) end = v.length + rest.trimEnd().length;
    // Header and payload start with "eyJ" (base64url of '{"'): a JWT, even when OCR broke it.
    if (/^eyJ[A-Za-z0-9_-]{8,}\.\s?eyJ/.test(m.input.slice(valueStart, valueStart + v.length + rest.length))) entity = 'JWT_TOKEN';
    const evidence = entity === 'JWT_TOKEN' ? 'Secret-named configuration value with JWT structure' : h >= 3.5 ? 'Secret-named configuration value with high character entropy' : 'Secret-named configuration value';
    return { entity, evidence, ...(end !== undefined ? { start: 0, end } : {}) };
  },
});

export const ipv4 = patternRecognizer({
  id: 'net.ipv4',
  description: 'IPv4 address (dotted quad, each octet 0–255)',
  entity: 'IPV4_ADDRESS',
  re: /(?<![\d.\w])\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?(?![\d.]?\d)/,
  base: 0.65,
  format: 'IPv4 address format',
  validationName: 'Octet range check',
  negative: /\b(?:version|ver|build|release|v\d)/,
  validate: (v) => {
    const ip = v.split('/')[0]!;
    if (!V.ipv4Valid(ip)) return 'drop';
    return V.isPrivateIpv4(ip) ? { validation: 'pass', evidence: 'Private/internal IPv4 address' } : 'pass';
  },
});

export const ipv6 = patternRecognizer({
  id: 'net.ipv6',
  description: 'IPv6 address (RFC 4291 text forms)',
  entity: 'IPV6_ADDRESS',
  re: /(?<![\w:.])(?:[0-9A-Fa-f]{1,4}:|:):?(?:[0-9A-Fa-f]{0,4}:){0,6}(?:[0-9A-Fa-f]{1,4}|\d{1,3}(?:\.\d{1,3}){3})?(?![\w:])/,
  base: 0.65,
  format: 'IPv6 address format',
  validationName: 'IPv6 structure',
  validate: (v) => ((v.match(/:/g) ?? []).length >= 2 && V.ipv6Valid(v) && /[0-9a-f]/i.test(v) && v.length >= 6 ? 'pass' : 'drop'),
});

export const mac = patternRecognizer({
  id: 'net.mac',
  description: 'MAC address (six hex pairs separated by : or -)',
  entity: 'MAC_ADDRESS',
  re: /\b[0-9A-Fa-f]{2}([:-])[0-9A-Fa-f]{2}(?:\1[0-9A-Fa-f]{2}){4}\b/,
  base: 0.75,
  format: 'MAC address format',
});

export const uuid = patternRecognizer({
  id: 'net.uuid',
  description: 'UUID (RFC 9562 versions 1–8)',
  entity: 'UUID',
  reclassify: ['INFRASTRUCTURE_IDENTIFIER', 'CUSTOMER_ID', 'SESSION_ID', 'API_KEY', 'ACCESS_TOKEN', 'TRANSACTION_ID'],
  re: /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}\b/,
  base: 0.55,
  format: 'UUID format',
});

export const imei = patternRecognizer({
  id: 'device.imei',
  description: 'IMEI (15 digits, Luhn); requires a label',
  entity: 'IMEI',
  re: /(?<![\d-])\d{2}-?\d{6}-?\d{6}-?\d(?![\d-])/,
  base: 0.5,
  requireContext: true,
  format: '15-digit device identifier',
  validationName: 'Luhn checksum',
  validate: (v) => (V.luhn(V.digitsOnly(v)) ? 'pass' : 'drop'),
});

const INTERNAL_TLD = '(?:internal|local|lan|corp|intranet|localdomain|home\\.arpa|private)';

export const internalUrl = patternRecognizer({
  id: 'net.internal-url',
  description: 'URL pointing at localhost, a private IP range or an internal domain',
  entity: 'INTERNAL_URL',
  re: new RegExp(
    `\\bhttps?:\\/\\/(?:localhost|127\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}|10\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}|192\\.168\\.\\d{1,3}\\.\\d{1,3}|172\\.(?:1[6-9]|2\\d|3[01])\\.\\d{1,3}\\.\\d{1,3}|[a-z0-9-]{1,63}(?:\\.[a-z0-9-]{1,63}){0,6}\\.${INTERNAL_TLD})(?::\\d{1,5})?(?:\\/[^\\s]{0,300})?`,
    'i',
  ),
  base: 0.75,
  format: 'Internal URL',
});

export const internalHost = patternRecognizer({
  id: 'net.internal-hostname',
  description: 'Hostname in an internal-only domain (.internal, .local, .corp, .lan, …)',
  entity: 'INTERNAL_HOSTNAME',
  re: new RegExp(`(?<![\\w./:-])[a-z0-9-]{1,63}(?:\\.[a-z0-9-]{1,63}){0,6}\\.${INTERNAL_TLD}\\b(?!\\.\\w)`, 'i'),
  base: 0.6,
  format: 'Internal hostname',
});

export const awsArn = patternRecognizer({
  id: 'infra.aws-arn',
  description: 'AWS resource name containing a 12-digit account ID',
  entity: 'INFRASTRUCTURE_IDENTIFIER',
  re: /\barn:aws[a-z-]{0,12}:[a-z0-9-]{1,64}:[a-z0-9-]{0,32}:\d{12}:[^\s]{1,256}/,
  base: 0.8,
  format: 'AWS ARN',
  label: 'Cloud resource identifier',
});

export const confidentialMarking = patternRecognizer({
  id: 'legal.confidential-marking',
  description: 'Confidentiality or privilege marking',
  entity: 'CONFIDENTIAL_MARKING',
  re: /\b(?:STRICTLY CONFIDENTIAL|CONFIDENTIAL|INTERNAL USE ONLY|FOR INTERNAL USE ONLY|PROPRIETARY(?: AND CONFIDENTIAL)?|TRADE SECRET|ATTORNEY[- ]CLIENT PRIVILEGED?|PRIVILEGED (?:AND|&) CONFIDENTIAL|DO NOT DISTRIBUTE|NOT FOR DISTRIBUTION)\b/,
  base: 0.7,
  format: 'Confidentiality marking',
});

export const courtDocket = patternRecognizer({
  id: 'legal.us-docket',
  description: 'US federal court docket number (N:YY-cv-NNNNN)',
  entity: 'COURT_CASE_NUMBER',
  re: /\b\d{1,2}:\d{2}-(?:cv|cr|mj|bk|mc|md)-\d{3,6}(?:-[A-Z]{2,4}){0,3}\b/i,
  base: 0.75,
  format: 'Federal docket number format',
});

export const vin = patternRecognizer({
  id: 'transport.vin',
  description: 'Vehicle Identification Number (17 chars, no I/O/Q; North-American check digit)',
  entity: 'VIN',
  re: /\b[A-HJ-NPR-Z0-9]{17}\b/,
  base: 0.7,
  format: 'VIN format',
  validationName: 'VIN check digit',
  validate: (v) => (!V.vinFormat(v) ? 'drop' : V.vinCheckDigitOk(v) ? 'pass' : { requireContext: true }),
});

/* -------------------------- private key blocks ----------------------------- */

const BEGIN = /-----BEGIN ((?:RSA |EC |DSA |OPENSSH |ENCRYPTED |PGP )?PRIVATE KEY(?: BLOCK)?)-----/;
const BODY = /^[A-Za-z0-9+/=:\s-]{8,}$/;

/** PEM / OpenSSH / PGP private key blocks: BEGIN line through END line (or the end of the base64 body). */
export const privateKeyBlock: Recognizer = {
  id: 'secret.private-key-block',
  version: '1.0.0',
  description: 'PEM, OpenSSH or PGP private key block (BEGIN … END)',
  entityTypes: ['PEM_PRIVATE_KEY', 'SSH_PRIVATE_KEY'],
  kind: 'block',
  find(page: TextPage): RawFinding[] {
    const out: RawFinding[] = [];
    for (let i = 0; i < page.rows.length; i++) {
      const rowText = page.rows[i]!.cells.map((c) => c.text).join(' ');
      const m = BEGIN.exec(rowText.replace(/\s+(?=-----)|(?<=-----)\s+/g, ''));
      if (!m) continue;
      const kind = m[1]!;
      const spans: Span[] = [];
      let j = i;
      let ended = false;
      for (; j < page.rows.length && j < i + 120; j++) {
        const row = page.rows[j]!;
        const t = row.cells.map((c) => c.text).join(' ');
        if (j > i && !/-----END/.test(t) && !BODY.test(t)) break;
        for (const c of row.cells) spans.push({ cell: c, start: 0, end: c.text.length });
        if (/-----END/.test(t)) {
          ended = true;
          break;
        }
      }
      const entity: EntityType = kind.startsWith('OPENSSH') ? 'SSH_PRIVATE_KEY' : 'PEM_PRIVATE_KEY';
      out.push({
        entityType: entity,
        spans,
        base: 0.95,
        methods: ['pattern', 'layout'],
        evidence: [ev('format', ended ? 'Private key block (BEGIN … END)' : 'Private key header and key body')],
        label: kind.startsWith('PGP') ? 'PGP private key' : undefined,
      });
      i = j;
    }
    return out;
  },
};

export const digitalRecognizers = [
  ...providerTokens, jwt, authHeader, bearer, sessionCookie, cookieHeader, connectionString, urlCredentials, envSecret,
  ipv4, ipv6, mac, uuid, imei, internalUrl, internalHost, awsArn, confidentialMarking, courtDocket, vin, privateKeyBlock,
];
