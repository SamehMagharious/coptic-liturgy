/**
 * Text side of "Find my place": clean what the phone's recognizer wrote and turn text into
 * match features. Port of tools/audio-locate/matcher.py (clean_asr, collapse_loops) and
 * matcher2.py (features), tested on recorded liturgies.
 *
 * Features:
 *  - Arabic script (Arabic and Coptic in Arabic letters): consonant trigrams of the same
 *    skeleton the search uses, so spelling variants of the Coptic still match;
 *  - English: word unigrams (minus stop words) and bigrams, with older forms folded
 *    (thee/thy → you/your) and a light suffix stem, since churches use different translations.
 */
import { skeleton } from "../search";

const OLD_ENGLISH: Record<string, string> = {
  thee: "you", thou: "you", ye: "you", thy: "your", thine: "your",
  hath: "has", doth: "does", art: "are", hast: "have", shalt: "shall", wilt: "will",
};
const SUFFIXES = ["eth", "est", "ing", "ed", "es", "s"];
const STOP = new Set([
  "the", "and", "of", "to", "a", "in", "for", "is", "o", "that", "we", "us", "our", "you", "your", "with",
  "be", "unto", "who", "which", "all", "this", "by", "on", "as", "are", "it", "from", "his", "him", "he",
]);

export function englishWords(s: string): string[] {
  const words = s.toLowerCase().match(/[a-z]+/g) ?? [];
  return words.map((raw) => {
    let w = OLD_ENGLISH[raw] ?? raw;
    for (const suf of SUFFIXES) {
      if (w.length > suf.length + 3 && w.endsWith(suf)) {
        w = w.slice(0, -suf.length);
        break;
      }
    }
    return w;
  });
}

/** Consonant trigrams for Arabic script + word unigrams/bigrams for English. */
export function features(text: string): Set<string> {
  const f = new Set<string>();
  const k = skeleton(text.replace(/[A-Za-z]/g, " ")).text;
  for (let i = 0; i + 3 <= k.length; i++) f.add(k.slice(i, i + 3));
  const w = englishWords(text);
  for (const x of w) if (!STOP.has(x)) f.add("w:" + x);
  for (let i = 0; i + 1 < w.length; i++) f.add("b:" + w[i] + "_" + w[i + 1]);
  return f;
}

/** Keep one copy of a phrase the recognizer repeated over and over (2–7 word phrases). */
export function collapseLoops(words: string[]): string[] {
  let cur = words;
  for (let n = 2; n < 8; n++) {
    const res: string[] = [];
    for (const w of cur) {
      res.push(w);
      if (res.length >= 2 * n) {
        let same = true;
        for (let i = 0; i < n; i++) {
          if (res[res.length - n + i] !== res[res.length - 2 * n + i]) {
            same = false;
            break;
          }
        }
        if (same) res.splice(res.length - n, n);
      }
    }
    cur = res;
  }
  return cur;
}

/**
 * Remove recognizer glitches: words that are one letter stretched ("آآآآ"), immediate
 * repeats, windows made of one or two words repeating, repeated phrases, and letters
 * stretched three or more times ("نااااا" → "نا").
 */
export function cleanHeard(text: string): string {
  const words = text.split(/\s+/).filter((w) => w && !/^(.)\1{3,}$/u.test(w));
  let out: string[] = [];
  for (const w of words) if (out[out.length - 1] !== w) out.push(w);
  if (out.length >= 6 && new Set(out).size <= 2) return "";
  out = out.map((w) => w.replace(/(.)\1{2,}/gu, "$1"));
  return collapseLoops(out).join(" ");
}
