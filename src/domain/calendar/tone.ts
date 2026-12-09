/**
 * Which tune (لحن) hymns are chanted in on a given day: annual (سنوي), joyful (فرايحي),
 * Kiahk (كيهكي), lenten (صيامي), Palm Sunday (شعانيني) or sorrowful (حزايني).
 *
 * The rules are one ordered table — the first rule that matches wins — so they're easy to
 * review and refine (see docs/TONES.md for the sources). Pure; no UI or platform imports.
 */
import type { Tone } from "../audio/schema";
import { CopticMonth as M, type CopticDate } from "./coptic";
import type { LiturgicalContext } from "./context";

const md = (c: CopticDate) => c.month * 100 + c.day;
/** Coptic month/day range, inclusive (ranges don't wrap the year here). */
const between = (c: CopticDate, from: [number, number], to: [number, number]) =>
  md(c) >= from[0] * 100 + from[1] && md(c) <= to[0] * 100 + to[1];

export interface ToneRule {
  tone: Tone;
  /** Short reason, for docs and tests. */
  why: string;
  when: (ctx: LiturgicalContext) => boolean;
}

/** Ordered: first match wins. */
export const TONE_RULES: readonly ToneRule[] = [
  { tone: "palm", why: "Palm Sunday (a week before the Resurrection)", when: (x) => x.date - x.easter === -7 },
  // Both feasts of the Cross (17–19 Thout, 10 Paremhat) are chanted in the Palm Sunday tune.
  { tone: "palm", why: "Feast of the Cross", when: (x) => x.tags.has("feast-cross") },
  // Holy Week, Monday to Good Friday. Bright Saturday mixes joyful and annual tunes: no single tune.
  {
    tone: "sorrowful",
    why: "Holy Week (Pascha)",
    when: (x) => x.tags.has("holy-week") && x.date - x.easter <= -2,
  },
  { tone: "joyful", why: "Feasts of the Lord", when: (x) => x.tags.has("feast-lord") },
  { tone: "joyful", why: "Holy Fifty Days", when: (x) => x.tags.has("pascha50") },
  { tone: "joyful", why: "Nayrouz until the Feast of the Cross", when: (x) => between(x.coptic, [M.Thout, 1], [M.Thout, 16]) },
  // Nativity (29 Kiahk) to the Circumcision (6 Tobi); Theophany (11 Tobi) and Cana (13 Tobi)
  {
    tone: "joyful",
    why: "Nativity to Circumcision",
    when: (x) => between(x.coptic, [M.Koiak, 29], [M.Koiak, 30]) || between(x.coptic, [M.Tobi, 1], [M.Tobi, 6]),
  },
  { tone: "joyful", why: "Theophany and Cana", when: (x) => between(x.coptic, [M.Tobi, 11], [M.Tobi, 13]) },
  // In Kiahk only some hymns (the Psalm, communion hymns) change; the rest stay annual,
  // which is what playback falls back to when a hymn has no Kiahk recording.
  { tone: "kiahk", why: "Month of Kiahk", when: (x) => x.tags.has("kiahk") },
  // Great Lent has a weekday and a weekend Lenten rite; which hymns change differs between
  // them, so each Lenten recording is for the days its hymn is chanted (items' own conditions).
  { tone: "lenten", why: "Great Lent", when: (x) => x.tags.has("great-lent") },
  // The Fast of Nineveh (Mon–Wed) and the Feast of Jonah (the Thursday after it)
  {
    tone: "lenten",
    why: "Fast and Feast of Jonah",
    when: (x) => x.tags.has("jonah-fast") || x.date - x.easter === -66,
  },
];

export function toneForDay(ctx: LiturgicalContext): Tone {
  return toneRuleForDay(ctx)?.tone ?? "annual";
}

export function toneRuleForDay(ctx: LiturgicalContext): ToneRule | undefined {
  return TONE_RULES.find((r) => r.when(ctx));
}
