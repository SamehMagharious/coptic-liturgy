/**
 * Splits a block's Coptic-in-Arabic text into the "lines" that playback highlights.
 * Pure and import-free on purpose: tools run it directly with `node` (type stripping),
 * so timing files made by tools and the app always agree on line numbering.
 *
 * Rule: break after sentence/phrase punctuation (. ، , : ؛ ! ? ؟) or a newline;
 * then cut any piece longer than MAX_WORDS into near-equal pieces of ≤ TARGET_WORDS.
 */
export const MAX_WORDS = 10;
export const TARGET_WORDS = 8;

export function splitLines(text: string): string[] {
  const pieces = text
    .split(/(?<=[.،,:؛!?؟])\s+|\s*\n+\s*/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  const out: string[] = [];
  for (const p of pieces) {
    const words = p.split(/\s+/);
    if (words.length <= MAX_WORDS) {
      out.push(p);
      continue;
    }
    const n = Math.ceil(words.length / TARGET_WORDS);
    for (let k = 0; k < n; k++) {
      const a = Math.round((k * words.length) / n);
      const b = Math.round(((k + 1) * words.length) / n);
      out.push(words.slice(a, b).join(" "));
    }
  }
  return out;
}
