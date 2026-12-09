/**
 * Conservative, detection-only normalisation. Works per token, so geometry is
 * always recovered at token level; nothing here modifies the document.
 */

const MAP: Record<string, string> = {
  '\u2010': '-', '\u2011': '-', '\u2012': '-', '\u2013': '-', '\u2014': '-', '\u2015': '-', '\u2212': '-', '\uFE63': '-', '\uFF0D': '-',
  '\u2018': "'", '\u2019': "'", '\u201A': "'", '\u201B': "'", '\u2032': "'",
  '\u201C': '"', '\u201D': '"', '\u201E': '"', '\u2033': '"',
  '\u00A0': ' ', '\u2007': ' ', '\u202F': ' ', '\u2009': ' ', '\u200A': ' ',
  '\u00AB': '<', '\u2039': '<', // OCR often reads MRZ fillers '<' as guillemets
  '\u2024': '.', '\u2027': '.',
};
// Zero-width and BOM characters carry no visible meaning and break patterns.
const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;

export function normalizeToken(raw: string): string {
  const nfkc = raw.normalize('NFKC').replace(ZERO_WIDTH, '');
  let out = '';
  for (const ch of nfkc) out += MAP[ch] ?? ch;
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * OCR confusables inside an otherwise numeric value: O/o/Q/D→0, I/l/|/!→1,
 * Z→2, S/s→5, B→8, G→6, g→9. Returns null when the token is not "mostly digits"
 * (≥ 60 %), so words are never rewritten. Used only by identifier recognizers,
 * and recorded as evidence that lowers confidence.
 */
const CONF: Record<string, string> = { O: '0', o: '0', Q: '0', D: '0', I: '1', l: '1', '|': '1', '!': '1', Z: '2', S: '5', s: '5', B: '8', G: '6', g: '9' };

export function repairDigits(value: string): { text: string; repaired: boolean } | null {
  const chars = [...value];
  const digits = chars.filter((c) => c >= '0' && c <= '9').length;
  const alnum = chars.filter((c) => /[A-Za-z0-9|!]/.test(c)).length;
  if (alnum === 0 || digits / alnum < 0.6) return null;
  let repaired = false;
  const text = chars
    .map((c) => {
      const r = CONF[c];
      if (r) {
        repaired = true;
        return r;
      }
      return c;
    })
    .join('');
  return { text, repaired };
}

/**
 * Length-preserving fold for label matching: lower-case and strip diacritics
 * character by character (ł→l, ó→o, ß→s, й→и), so offsets in the folded
 * string equal offsets in the original.
 */
export function foldLabel(s: string): string {
  let out = '';
  for (const ch of s) {
    const lower = ch.toLowerCase();
    if (lower === 'ł') out += 'l';
    else if (lower === 'ß') out += 's';
    else {
      const base = lower.normalize('NFD')[0] ?? lower;
      // Keep UTF-16 length identical (astral characters keep their own form).
      out += base.length === ch.length ? base : ch;
    }
  }
  return out;
}
