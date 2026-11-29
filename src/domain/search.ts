/**
 * Full-text search over a liturgy: item titles and every text block
 * (Arabic, Coptic in Arabic letters, English). Rubrics are not indexed.
 *
 * Coptic-Arabic spellings vary a lot between books (أوأوشت / اوشت, إيفول / إيقول,
 * ميطابانطون / ميطا بانطون), so matching runs at three strengths:
 *   1. phrase   — light normalisation (hamza/alef forms, tashkeel, ى/ي, ة/ه …)
 *   2. words    — every query word appears in the block, any order
 *   3. skeleton — consonants only, spaces removed, look-alike letters folded
 * Stronger matches rank higher. All offsets map back to the original text,
 * so the UI can highlight exactly what matched.
 */
import type { Item, Liturgy, Role, Section } from "./content/schema";

// ---------------------------------------------------------------- normalising

export interface Normalized {
  text: string;
  /** map[i] = index in the original string of normalized char i */
  map: number[];
  /** skeleton only: starts[i] = char i is the first consonant of its word */
  starts?: boolean[];
}

const TASHKEEL = /[ً-ٰٟۖ-ۭـ]/; // harakat, superscript alef, Quranic marks, tatweel
const LIGHT: Record<string, string> = {
  أ: "ا", إ: "ا", آ: "ا", ٱ: "ا", ى: "ي", ة: "ه", ؤ: "و", ئ: "ي", ء: "",
  ڤ: "ف", چ: "ج", پ: "ب", گ: "ك", ک: "ك", ی: "ي",
};
// Letters that Coptic-Arabic books use interchangeably for the same Coptic sound.
const SKELETON: Record<string, string> = { ق: "ف", ط: "ت", ص: "س", ض: "د", ظ: "ز", ذ: "ز", ث: "س", غ: "ج", ك: "ك" };
const VOWELS = new Set(["ا", "و", "ي", "ه"]); // long vowels; final ه is often a vowel in transliteration

const isWordChar = (c: string) => /[\p{L}\p{N}]/u.test(c);

/** Light normalisation: keeps word boundaries (runs of non-letters become one space). */
export function normalizeLight(s: string): Normalized {
  let text = "";
  const map: number[] = [];
  let lastSpace = true;
  for (let i = 0; i < s.length; i++) {
    let c = s[i]!;
    if (TASHKEEL.test(c)) continue;
    c = c.toLowerCase();
    if (c in LIGHT) c = LIGHT[c]!;
    else if (/[a-zÀ-ɏ]/.test(c)) c = c.normalize("NFD")[0]!; // é → e
    if (c === "") continue;
    if (!isWordChar(c)) {
      if (lastSpace) continue;
      c = " ";
      lastSpace = true;
    } else lastSpace = false;
    text += c;
    map.push(i);
  }
  if (text.endsWith(" ")) {
    text = text.slice(0, -1);
    map.pop();
  }
  return { text, map };
}

/** Consonant skeleton for fuzzy transliteration matching (Arabic script only). */
export function skeleton(s: string): Normalized {
  const light = normalizeLight(s);
  let text = "";
  const map: number[] = [];
  const starts: boolean[] = [];
  let newWord = true;
  for (let i = 0; i < light.text.length; i++) {
    let c = light.text[i]!;
    if (c === " ") {
      newWord = true;
      continue;
    }
    if (VOWELS.has(c)) continue;
    if (c in SKELETON) c = SKELETON[c]!;
    if (text.endsWith(c) && !newWord) continue; // doubled letters: إمموك = إموك
    text += c;
    map.push(light.map[i]!);
    starts.push(newWord);
    newWord = false;
  }
  return { text, map, starts };
}

const hasArabic = (s: string) => /[؀-ۿ]/.test(s);

// ---------------------------------------------------------------- index

export type Field = "title" | "ar" | "copAr" | "en";

interface Entry {
  item: Item;
  section: Section;
  blockId: string | null;
  role: Role | null;
  field: Field;
  original: string;
  light: Normalized;
  skel: Normalized | null;
}

export interface SearchIndex {
  entries: Entry[];
}

export function buildIndex(liturgy: Liturgy): SearchIndex {
  const entries: Entry[] = [];
  const add = (item: Item, section: Section, blockId: string | null, role: Role | null, field: Field, text?: string) => {
    if (!text) return;
    entries.push({
      item,
      section,
      blockId,
      role,
      field,
      original: text,
      light: normalizeLight(text),
      skel: hasArabic(text) ? skeleton(text) : null,
    });
  };
  for (const section of liturgy.sections) {
    for (const item of section.items) {
      add(item, section, null, null, "title", item.title.ar);
      add(item, section, null, null, "title", item.title.en);
      for (const b of item.blocks) {
        if (b.type !== "text") continue;
        add(item, section, b.id, b.role, "ar", b.ar);
        add(item, section, b.id, b.role, "copAr", b.copAr);
        add(item, section, b.id, b.role, "en", b.en);
      }
    }
  }
  return { entries };
}

// ---------------------------------------------------------------- query

export interface Hit {
  blockId: string | null;
  field: Field;
  role: Role | null;
  /** snippet of the original text with highlight ranges relative to the snippet */
  snippet: string;
  ranges: [number, number][];
  strength: "phrase" | "words" | "skeleton";
}

export interface Result {
  item: Item;
  section: Section;
  score: number;
  hits: Hit[];
}

export interface SearchOptions {
  peopleOnly?: boolean;
  limit?: number;
}

const SNIPPET = 90; // characters of context shown around a match

function findAll(hay: string, needle: string): number[] {
  const out: number[] = [];
  if (!needle) return out;
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) out.push(i);
  return out;
}

/**
 * Occurrences of `w` that begin a word (so "تين" does not match inside "خاتين"),
 * allowing up to two attached Arabic prefixes (و ف ب ل ك), as in "والقوات".
 */
const PREFIXES = "وفبلك";
function wordStarts(hay: string, w: string) {
  return findAll(hay, w).filter((i) => {
    let j = i;
    while (j > 0 && i - j < 2 && PREFIXES.includes(hay[j - 1]!)) j--;
    return j === 0 || hay[j - 1] === " ";
  });
}

/** Original-text ranges for normalized ranges. */
function toOriginal(n: Normalized, ranges: [number, number][]): [number, number][] {
  return ranges.map(([s, e]) => [n.map[s]!, n.map[e - 1]! + 1]);
}

function makeSnippet(original: string, ranges: [number, number][]): { snippet: string; ranges: [number, number][] } {
  ranges = [...ranges].sort((a, b) => a[0] - b[0]);
  const first = ranges[0]!;
  if (original.length <= SNIPPET * 2) return { snippet: original, ranges };
  let start = Math.max(0, first[0] - SNIPPET / 2);
  let end = Math.min(original.length, start + SNIPPET * 2);
  start = Math.max(0, end - SNIPPET * 2);
  // snap to word boundaries
  if (start > 0) {
    const sp = original.indexOf(" ", start);
    if (sp !== -1 && sp < first[0]) start = sp + 1;
  }
  if (end < original.length) {
    const sp = original.lastIndexOf(" ", end);
    if (sp > first[1]) end = sp;
  }
  const pre = start > 0 ? "… " : "";
  const post = end < original.length ? " …" : "";
  const shift = start - pre.length;
  return {
    snippet: pre + original.slice(start, end) + post,
    ranges: ranges
      .filter(([s, e]) => s >= start && e <= end)
      .map(([s, e]) => [s - shift, e - shift] as [number, number]),
  };
}

function matchEntry(e: Entry, qLight: string, qWords: string[], qSkel: string): Hit | null {
  let strength: Hit["strength"] | null = null;
  let ranges: [number, number][] = [];
  let norm: Normalized = e.light;

  const phrase = findAll(e.light.text, qLight);
  if (phrase.length) {
    strength = "phrase";
    ranges = phrase.map((i) => [i, i + qLight.length]);
  } else if (qWords.length > 1 && qWords.every((w) => wordStarts(e.light.text, w).length)) {
    strength = "words";
    ranges = qWords.flatMap((w) => wordStarts(e.light.text, w).slice(0, 2).map((i) => [i, i + w.length] as [number, number]));
  } else if (e.skel && qSkel.length >= 3) {
    const sk = findAll(e.skel.text, qSkel).filter((i) => e.skel!.starts![i]);
    if (sk.length) {
      strength = "skeleton";
      norm = e.skel;
      ranges = sk.map((i) => [i, i + qSkel.length]);
    }
  }
  if (!strength) return null;
  const orig = toOriginal(norm, ranges.slice(0, 6));
  const { snippet, ranges: snipRanges } = makeSnippet(e.original, orig);
  return { blockId: e.blockId, field: e.field, role: e.role, snippet, ranges: snipRanges, strength };
}

const STRENGTH_SCORE = { phrase: 50, words: 30, skeleton: 15 } as const;
const MIN_QUERY = 2;

export function search(index: SearchIndex, query: string, opts: SearchOptions = {}): Result[] {
  const qLight = normalizeLight(query).text;
  if (qLight.replace(/ /g, "").length < MIN_QUERY) return [];
  const qWords = qLight.split(" ").filter((w) => w.length >= 2);
  const qSkel = hasArabic(query) ? skeleton(query).text : "";

  const byItem = new Map<string, Result>();
  for (const e of index.entries) {
    if (opts.peopleOnly && e.field !== "title" && e.role !== "people") continue;
    if (opts.peopleOnly && e.field === "title") continue;
    const hit = matchEntry(e, qLight, qWords, qSkel);
    if (!hit) continue;
    let score = STRENGTH_SCORE[hit.strength];
    if (e.field === "title") score += 60;
    if (e.role === "people") score += 8;
    if (hit.strength === "phrase" && hit.ranges.length) {
      // bonus when the match starts a word
      const [s] = hit.ranges[0]!;
      if (s === 0 || !isWordChar(hit.snippet[s - 1] ?? " ")) score += 6;
    }
    let r = byItem.get(e.item.id);
    if (!r) {
      r = { item: e.item, section: e.section, score: 0, hits: [] };
      byItem.set(e.item.id, r);
    }
    r.score = Math.max(r.score, score) + 1; // more matching blocks rank slightly higher
    // one hit per block is enough (prefer the field that matched most strongly)
    const same = r.hits.findIndex((h) => h.blockId === hit.blockId && h.blockId !== null);
    if (same === -1) r.hits.push(hit);
    else if (STRENGTH_SCORE[hit.strength] > STRENGTH_SCORE[r.hits[same]!.strength]) r.hits[same] = hit;
  }
  const results = [...byItem.values()];
  for (const r of results) {
    r.hits.sort((a, b) => STRENGTH_SCORE[b.strength] - STRENGTH_SCORE[a.strength]);
  }
  results.sort((a, b) => b.score - a.score);
  return results.slice(0, opts.limit ?? 60);
}
