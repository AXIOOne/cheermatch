// Text cleanup for pdf-lib's built-in fonts, which can only draw WinAnsi
// (Windows-1252) characters and throw on anything else. Runtime-neutral: used
// by the browser PDF builders and the Deno email renderer.

const CP1252_EXTRA = new Set(Array.from('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'));

function drawable(ch: string): boolean {
  const code = ch.codePointAt(0)!;
  return ch === '\n' || (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || CP1252_EXTRA.has(ch);
}

/**
 * Returns text every built-in PDF font can draw. Look-alikes are swapped for
 * drawable ones (tabs and odd spaces, dictation bullets, hyphens), accents are
 * kept where the font has them, and invisible or undrawable characters are
 * dropped. Line breaks are kept as "\n".
 */
export function pdfSafeText(text: string): string {
  const swapped = text
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/[\t\u2000-\u200a\u202f\u205f\u3000]/g, ' ')
    .replace(/[\u2023\u2043\u2219\u25aa\u25cf\u25e6]/g, '•')
    .replace(/[\u2010-\u2012\u2212]/g, '-')
    .replace(/\u2015/g, '—');
  let out = '';
  for (const ch of swapped) {
    if (drawable(ch)) { out += ch; continue; }
    for (const part of ch.normalize('NFKD')) if (part !== '\n' && drawable(part)) out += part;
  }
  return out;
}

/** Applies pdfSafeText to every string inside plain objects and arrays. */
export function pdfSafeData<T>(value: T): T {
  if (typeof value === 'string') return pdfSafeText(value) as unknown as T;
  if (Array.isArray(value)) return value.map((item) => pdfSafeData(item)) as unknown as T;
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const copy: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) copy[key] = pdfSafeData(item);
    return copy as T;
  }
  return value;
}
