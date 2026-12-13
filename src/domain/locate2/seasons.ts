/**
 * Which seasonal Fraction prayers apply on a day (the "any time" ones always do). Season names are those of
 * content/locate/fractions.json; the day's tags come from the calendar (src/domain/calendar/context.ts).
 */
import type { LiturgicalContext } from "../calendar/context";
import { CopticMonth as M } from "../calendar/coptic";

const { Koiak: KOIAK, Tobi: TOBI, Meshir: MESHIR, Paremhat: PAREMHAT, Pashons: PASHONS, Mesori: MESORI } = M;

export function fractionSeasonsFor(ctx: LiturgicalContext): Set<string> {
  const t = ctx.tags;
  const { month, day } = ctx.coptic;
  const rel = ctx.date - ctx.easter;
  const s = new Set<string>();
  if (t.has("nayrouz")) s.add("nayrouz");
  if (t.has("nativity-fast")) s.add("nativity-fast");
  if (t.has("feast-lord")) s.add("feasts-lord");
  if (t.has("nativity-theophany")) {
    s.add("nativity");
    if (month === TOBI && day >= 11) s.add("theophany");
  }
  if (month === KOIAK && day === 29) s.add("nativity");
  if (month === TOBI && day === 6) s.add("circumcision");
  if (month === TOBI && day === 11) s.add("theophany");
  if (month === TOBI && day === 13) s.add("cana");
  if (month === MESHIR && day === 8) s.add("circumcision"); // Entry into the Temple shares the Circumcision fraction
  if (month === PAREMHAT && day === 29) s.add("annunciation");
  if (month === PASHONS && day === 24) s.add("entry-egypt");
  if (month === MESORI && day === 13) s.add("transfiguration");
  if (month === MESORI && day <= 16) s.add("virgin-fast");
  if (t.has("feast-mary")) s.add("virgin-angels");
  if (t.has("great-lent")) s.add(ctx.weekday === 0 ? "lent-sunday" : "lent");
  if (rel === -7) s.add("palm");
  if (rel === -3) s.add("covenant-thursday");
  if (rel === -1) s.add("bright-saturday");
  if (t.has("pascha50")) {
    s.add("pascha50");
    if (rel <= 7) s.add("pascha");
  }
  if (t.has("apostles-fast")) s.add("apostles");
  return s;
}
