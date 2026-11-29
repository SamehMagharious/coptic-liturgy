/**
 * Calendar arithmetic on "fixed" day numbers (Rata Die: day 1 = Monday, 1 Jan 1 CE Gregorian).
 * Algorithms follow Reingold & Dershowitz, "Calendrical Calculations".
 * Pure functions, no Date objects, so results never depend on the device time zone.
 */

export type Fixed = number;

export interface GregorianDate {
  year: number;
  month: number; // 1-12
  day: number;
}

export interface CopticDate {
  year: number; // Anno Martyrum
  month: number; // 1 = Thout … 12 = Mesori, 13 = Nasie
  day: number;
}

export enum CopticMonth {
  Thout = 1,
  Paopi,
  Hathor,
  Koiak,
  Tobi,
  Meshir,
  Paremhat,
  Parmouti,
  Pashons,
  Paoni,
  Epip,
  Mesori,
  Nasie,
}

export const COPTIC_MONTH_NAMES: Record<number, { en: string; ar: string }> = {
  1: { en: "Thout", ar: "توت" },
  2: { en: "Paopi", ar: "بابه" },
  3: { en: "Hathor", ar: "هاتور" },
  4: { en: "Kiahk", ar: "كيهك" },
  5: { en: "Tobi", ar: "طوبه" },
  6: { en: "Meshir", ar: "أمشير" },
  7: { en: "Paremhat", ar: "برمهات" },
  8: { en: "Parmouti", ar: "برموده" },
  9: { en: "Pashons", ar: "بشنس" },
  10: { en: "Paoni", ar: "بؤونه" },
  11: { en: "Epip", ar: "أبيب" },
  12: { en: "Mesori", ar: "مسرى" },
  13: { en: "Nasie", ar: "النسيء" },
};

const floorDiv = (a: number, b: number) => Math.floor(a / b);
const mod = (a: number, b: number) => a - b * Math.floor(a / b);

export const isGregorianLeap = (y: number) => mod(y, 4) === 0 && ![100, 200, 300].includes(mod(y, 400));

export function fixedFromGregorian({ year, month, day }: GregorianDate): Fixed {
  return (
    365 * (year - 1) +
    floorDiv(year - 1, 4) -
    floorDiv(year - 1, 100) +
    floorDiv(year - 1, 400) +
    floorDiv(367 * month - 362, 12) +
    (month <= 2 ? 0 : isGregorianLeap(year) ? -1 : -2) +
    day
  );
}

export function gregorianFromFixed(date: Fixed): GregorianDate {
  const d0 = date - 1;
  const n400 = floorDiv(d0, 146097);
  const d1 = mod(d0, 146097);
  const n100 = floorDiv(d1, 36524);
  const d2 = mod(d1, 36524);
  const n4 = floorDiv(d2, 1461);
  const d3 = mod(d2, 1461);
  const n1 = floorDiv(d3, 365);
  let year = 400 * n400 + 100 * n100 + 4 * n4 + n1;
  if (!(n100 === 4 || n1 === 4)) year += 1;
  const priorDays = date - fixedFromGregorian({ year, month: 1, day: 1 });
  const correction =
    date < fixedFromGregorian({ year, month: 3, day: 1 }) ? 0 : isGregorianLeap(year) ? 1 : 2;
  const month = floorDiv(12 * (priorDays + correction) + 373, 367);
  const day = date - fixedFromGregorian({ year, month, day: 1 }) + 1;
  return { year, month, day };
}

const isJulianLeap = (y: number) => mod(y, 4) === (y > 0 ? 0 : 3);

export function fixedFromJulian({ year, month, day }: GregorianDate): Fixed {
  const y = year < 0 ? year + 1 : year;
  return (
    -2 + // Julian epoch (RD of 1 Jan 1 Julian) minus 1
    365 * (y - 1) +
    floorDiv(y - 1, 4) +
    floorDiv(367 * month - 362, 12) +
    (month <= 2 ? 0 : isJulianLeap(year) ? -1 : -2) +
    day
  );
}

/** RD of 1 Thout 1 AM = 29 August 284 (Julian). */
export const COPTIC_EPOCH: Fixed = fixedFromJulian({ year: 284, month: 8, day: 29 });

export function fixedFromCoptic({ year, month, day }: CopticDate): Fixed {
  return COPTIC_EPOCH - 1 + 365 * (year - 1) + floorDiv(year, 4) + 30 * (month - 1) + day;
}

export function copticFromFixed(date: Fixed): CopticDate {
  const year = floorDiv(4 * (date - COPTIC_EPOCH) + 1463, 1461);
  const month = floorDiv(date - fixedFromCoptic({ year, month: 1, day: 1 }), 30) + 1;
  const day = date + 1 - fixedFromCoptic({ year, month, day: 1 });
  return { year, month, day };
}

/** 0 = Sunday … 6 = Saturday */
export const dayOfWeek = (date: Fixed) => mod(date, 7);

/** First `weekday` strictly after `date`. */
export const weekdayAfter = (weekday: number, date: Fixed) => date + 7 - mod(date + 7 - weekday, 7);

/** Orthodox (and Coptic) Easter Sunday for a Gregorian year, as a fixed date. */
export function copticEaster(gregorianYear: number): Fixed {
  const shiftedEpact = mod(14 + 11 * mod(gregorianYear, 19), 30);
  const paschalMoon = fixedFromJulian({ year: gregorianYear, month: 4, day: 19 }) - shiftedEpact;
  return weekdayAfter(0, paschalMoon);
}

/** Parse "YYYY-MM-DD" into a fixed date. */
export function fixedFromIso(iso: string): Fixed {
  const [y, m, d] = iso.split("-").map(Number);
  return fixedFromGregorian({ year: y!, month: m!, day: d! });
}

export function isoFromFixed(date: Fixed): string {
  const g = gregorianFromFixed(date);
  return `${g.year}-${String(g.month).padStart(2, "0")}-${String(g.day).padStart(2, "0")}`;
}

/** Today in the device's local time zone, as a fixed date. */
export function todayFixed(now: Date = new Date()): Fixed {
  return fixedFromGregorian({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });
}
