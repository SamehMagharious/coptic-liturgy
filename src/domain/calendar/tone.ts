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
  { tone: "sorrowful", why: "Holy Week (Pascha)", when: (x) => x.tags.has("holy-week") },
  { tone: "joyful", why: "Feasts of the Lord", when: (x) => x.tags.has("feast-lord") },
  { tone: "joyful", why: "Holy Fifty Days", when: (x) => x.tags.has("pascha50") },
  // Nayrouz (1 Thout) to the Feast of the Cross (17–19 Thout)
  { tone: "joyful", why: "Nayrouz to the Feast of the Cross", when: (x) => between(x.coptic, [M.Thout, 1], [M.Thout, 19]) },
  { tone: "joyful", why: "Feast of the Cross", when: (x) => x.tags.has("feast-cross") },
  // Nativity (29 Kiahk) to the Circumcision (6 Tobi); Theophany (11 Tobi) and Cana (13 Tobi)
  {
    tone: "joyful",
    why: "Nativity to Circumcision",
    when: (x) => between(x.coptic, [M.Koiak, 29], [M.Koiak, 30]) || between(x.coptic, [M.Tobi, 1], [M.Tobi, 6]),
  },
  { tone: "joyful", why: "Theophany and Cana", when: (x) => between(x.coptic, [M.Tobi, 11], [M.Tobi, 13]) },
  { tone: "kiahk", why: "Month of Kiahk", when: (x) => x.tags.has("kiahk") },
  { tone: "lenten", why: "Great Lent weekdays", when: (x) => x.tags.has("lent-weekday") },
  { tone: "lenten", why: "Fast of Nineveh", when: (x) => x.tags.has("jonah-fast") },
];

export function toneForDay(ctx: LiturgicalContext): Tone {
  return toneRuleForDay(ctx)?.tone ?? "annual";
}

export function toneRuleForDay(ctx: LiturgicalContext): ToneRule | undefined {
  return TONE_RULES.find((r) => r.when(ctx));
}
