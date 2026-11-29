/**
 * Turns a date (+ a few user toggles) into a LiturgicalContext: a set of tags
 * that content conditions are evaluated against.
 *
 * Tag vocabulary (keep in sync with docs/CONTENT.md):
 *   weekday:     sun mon tue wed thu fri sat
 *   tune days:   adam-days (Sun–Tue)  watos-days (Wed–Sat)
 *   seasons:     great-lent lent-weekday holy-week pascha50 kiahk nativity-fast
 *                apostles-fast jonah-fast nativity-theophany nayrouz
 *   fasting:     fast-weekday  (a fasting day that is not a Saturday/Sunday)
 *   feasts:      feast-lord feast-cross feast-mary
 *   agriculture: agri-waters agri-seeds agri-airs
 *   user:        bishop monastery
 */
import {
  CopticDate,
  CopticMonth as M,
  copticEaster,
  copticFromFixed,
  dayOfWeek,
  Fixed,
  fixedFromCoptic,
  gregorianFromFixed,
} from "./coptic";

export type Tag = string;

export interface ContextOptions {
  bishop?: boolean;
  monastery?: boolean;
}

export interface LiturgicalContext {
  date: Fixed;
  coptic: CopticDate;
  weekday: number;
  easter: Fixed;
  tags: ReadonlySet<Tag>;
  /** Most specific season / feast names for display, most important first. */
  labels: { en: string; ar: string }[];
}

const WEEKDAY_TAGS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

const inCopticRange = (c: CopticDate, from: [number, number], to: [number, number]) => {
  const v = c.month * 100 + c.day;
  const a = from[0] * 100 + from[1];
  const b = to[0] * 100 + to[1];
  return a <= b ? v >= a && v <= b : v >= a || v <= b; // ranges may wrap the Coptic new year
};

const isMD = (c: CopticDate, month: number, day: number) => c.month === month && c.day === day;

export function liturgicalContext(date: Fixed, opts: ContextOptions = {}): LiturgicalContext {
  const coptic = copticFromFixed(date);
  const weekday = dayOfWeek(date);
  const E = copticEaster(gregorianFromFixed(date).year);
  const rel = date - E; // days after Easter (negative = before)
  const tags = new Set<Tag>();
  const labels: { en: string; ar: string }[] = [];

  tags.add(WEEKDAY_TAGS[weekday]!);
  tags.add(weekday <= 2 ? "adam-days" : "watos-days");
  const isWeekend = weekday === 0 || weekday === 6;

  // ---- feasts of the Lord ---------------------------------------------------
  const lordFeasts: [boolean, string, string][] = [
    [isMD(coptic, M.Koiak, 29), "Feast of the Nativity", "عيد الميلاد المجيد"],
    [isMD(coptic, M.Tobi, 11), "Feast of the Theophany", "عيد الغطاس المجيد"],
    [isMD(coptic, M.Paremhat, 29), "Feast of the Annunciation", "عيد البشارة"],
    [rel === -7, "Palm Sunday", "أحد الشعانين"],
    [rel === 0, "Feast of the Resurrection", "عيد القيامة المجيد"],
    [rel === 39, "Feast of the Ascension", "عيد الصعود"],
    [rel === 49, "Feast of Pentecost", "عيد العنصرة"],
    [isMD(coptic, M.Tobi, 6), "Feast of the Circumcision", "عيد الختان"],
    [isMD(coptic, M.Tobi, 13), "Wedding at Cana", "عرس قانا الجليل"],
    [isMD(coptic, M.Meshir, 8), "Entry into the Temple", "دخول المسيح الهيكل"],
    [isMD(coptic, M.Pashons, 24), "Entry into Egypt", "دخول المسيح أرض مصر"],
    [isMD(coptic, M.Mesori, 13), "Feast of the Transfiguration", "عيد التجلي"],
  ];
  for (const [hit, en, ar] of lordFeasts) {
    if (hit) {
      tags.add("feast-lord");
      labels.push({ en, ar });
    }
  }
  if (inCopticRange(coptic, [M.Thout, 17], [M.Thout, 19]) || isMD(coptic, M.Paremhat, 10)) {
    tags.add("feast-cross");
    labels.push({ en: "Feast of the Cross", ar: "عيد الصليب" });
  }
  const maryFeasts: [boolean, string, string][] = [
    [isMD(coptic, M.Mesori, 16), "Assumption of St. Mary", "صعود جسد العذراء"],
    [isMD(coptic, M.Tobi, 21), "Departure of St. Mary", "نياحة العذراء"],
    [isMD(coptic, M.Pashons, 1), "Nativity of St. Mary", "ميلاد العذراء"],
    [isMD(coptic, M.Koiak, 3), "Presentation of St. Mary", "دخول العذراء الهيكل"],
    [isMD(coptic, M.Paoni, 21), "St. Mary (first church)", "تذكار العذراء"],
  ];
  for (const [hit, en, ar] of maryFeasts) {
    if (hit) {
      tags.add("feast-mary");
      labels.push({ en, ar });
    }
  }

  // ---- seasons ------------------------------------------------------------
  // Feast of the Apostles (5 Epip ≈ 12 July) that follows this year's Pentecost
  const apostlesFeast = fixedFromCoptic({ year: copticFromFixed(E).year, month: M.Epip, day: 5 });
  const season = (tag: Tag, en: string, ar: string) => {
    tags.add(tag);
    labels.push({ en, ar });
  };
  if (rel >= -69 && rel <= -67) season("jonah-fast", "Fast of Nineveh", "صوم نينوى");
  if (rel >= -55 && rel <= -8) {
    season("great-lent", "Great Lent", "الصوم الكبير");
    if (!isWeekend) tags.add("lent-weekday");
  }
  if (rel >= -6 && rel <= -1) season("holy-week", "Holy Week", "أسبوع الآلام");
  if (rel >= 0 && rel <= 49) season("pascha50", "Holy Fifty Days", "الخماسين المقدسة");
  if (rel >= 50 && date < apostlesFeast) season("apostles-fast", "Apostles' Fast", "صوم الرسل");
  if (inCopticRange(coptic, [M.Hathor, 16], [M.Koiak, 28])) season("nativity-fast", "Nativity Fast", "صوم الميلاد");
  if (coptic.month === M.Koiak) season("kiahk", "Month of Kiahk", "شهر كيهك");
  if (inCopticRange(coptic, [M.Koiak, 29], [M.Tobi, 11])) tags.add("nativity-theophany");
  if (inCopticRange(coptic, [M.Thout, 1], [M.Thout, 16])) season("nayrouz", "Nayrouz season", "فترة النيروز");

  // ---- fasting ---------------------------------------------------------------
  const fastingSeason = ["jonah-fast", "great-lent", "holy-week", "apostles-fast", "nativity-fast"].some((t) =>
    tags.has(t),
  );
  const weeklyFast =
    (weekday === 3 || weekday === 5) && !tags.has("pascha50") && !tags.has("nativity-theophany");
  if ((fastingSeason || weeklyFast) && !isWeekend && !tags.has("feast-lord")) tags.add("fast-weekday");

  // ---- agricultural seasons (for the litanies of waters / seeds / airs) -----
  if (inCopticRange(coptic, [M.Paoni, 12], [M.Paopi, 9])) tags.add("agri-waters");
  else if (inCopticRange(coptic, [M.Paopi, 10], [M.Tobi, 10])) tags.add("agri-seeds");
  else tags.add("agri-airs");

  if (opts.bishop) tags.add("bishop");
  if (opts.monastery) tags.add("monastery");

  return { date, coptic, weekday, easter: E, tags, labels };
}
