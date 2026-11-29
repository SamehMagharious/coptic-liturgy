import { describe, expect, it } from "vitest";
import {
  copticEaster,
  copticFromFixed,
  fixedFromCoptic,
  fixedFromGregorian,
  fixedFromIso,
  gregorianFromFixed,
  isoFromFixed,
} from "./coptic";
import { liturgicalContext } from "./context";

const g = (y: number, m: number, d: number) => fixedFromGregorian({ year: y, month: m, day: d });

describe("Gregorian <-> fixed", () => {
  it("round-trips a range of dates", () => {
    for (let d = g(1990, 1, 1); d < g(2040, 1, 1); d += 37) {
      expect(fixedFromGregorian(gregorianFromFixed(d))).toBe(d);
    }
  });
  it("parses and formats ISO dates", () => {
    expect(isoFromFixed(fixedFromIso("2026-11-29"))).toBe("2026-11-29");
  });
});

describe("Coptic calendar", () => {
  it("knows Coptic New Year (Nayrouz)", () => {
    expect(copticFromFixed(g(2025, 9, 11))).toEqual({ year: 1742, month: 1, day: 1 });
    expect(copticFromFixed(g(2023, 9, 12))).toEqual({ year: 1740, month: 1, day: 1 }); // before a Gregorian leap year
  });
  it("places Coptic Christmas (29 Kiahk) on 7 January", () => {
    expect(copticFromFixed(g(2026, 1, 7))).toEqual({ year: 1742, month: 4, day: 29 });
    expect(copticFromFixed(g(2025, 1, 7))).toEqual({ year: 1741, month: 4, day: 29 });
  });
  it("round-trips", () => {
    for (let d = g(2000, 1, 1); d < g(2035, 1, 1); d += 11) {
      expect(fixedFromCoptic(copticFromFixed(d))).toBe(d);
    }
  });
});

describe("Coptic Easter", () => {
  const known: [number, string][] = [
    [2023, "2023-04-16"],
    [2024, "2024-05-05"],
    [2025, "2025-04-20"],
    [2026, "2026-04-12"],
    [2027, "2027-05-02"],
    [2028, "2028-04-16"],
  ];
  it.each(known)("%i -> %s", (year, iso) => {
    expect(isoFromFixed(copticEaster(year))).toBe(iso);
  });
});

describe("liturgical context", () => {
  it("Sunday 29 Nov 2026 is in the Nativity Fast, not a fasting weekday", () => {
    const c = liturgicalContext(fixedFromIso("2026-11-29"));
    expect(c.tags.has("sun")).toBe(true);
    expect(c.tags.has("nativity-fast")).toBe(true);
    expect(c.tags.has("fast-weekday")).toBe(false);
    expect(c.tags.has("adam-days")).toBe(true);
    expect(c.tags.has("agri-seeds")).toBe(true);
    expect(c.tags.has("apostles-fast")).toBe(false);
    expect(c.labels.map((l) => l.en)).toEqual(["Nativity Fast"]);
  });
  it("Apostles' Fast runs from the day after Pentecost to 11 July", () => {
    // Easter 2026 = 12 Apr, Pentecost = 31 May
    expect(liturgicalContext(fixedFromIso("2026-05-31")).tags.has("apostles-fast")).toBe(false);
    expect(liturgicalContext(fixedFromIso("2026-06-01")).tags.has("apostles-fast")).toBe(true);
    expect(liturgicalContext(fixedFromIso("2026-07-11")).tags.has("apostles-fast")).toBe(true);
    expect(liturgicalContext(fixedFromIso("2026-07-12")).tags.has("apostles-fast")).toBe(false);
    const thu = liturgicalContext(fixedFromIso("2026-10-08"));
    expect(thu.tags.has("fast-weekday")).toBe(false);
  });
  it("a Wednesday in the year is a fasting weekday", () => {
    const c = liturgicalContext(fixedFromIso("2026-10-07"));
    expect(c.tags.has("wed")).toBe(true);
    expect(c.tags.has("fast-weekday")).toBe(true);
    expect(c.tags.has("watos-days")).toBe(true);
  });
  it("Wednesdays in the Holy Fifty Days are not fasting days", () => {
    const c = liturgicalContext(fixedFromIso("2026-04-22"));
    expect(c.tags.has("pascha50")).toBe(true);
    expect(c.tags.has("fast-weekday")).toBe(false);
  });
  it("Great Lent 2026 starts Monday 16 Feb and marks weekdays", () => {
    expect(liturgicalContext(fixedFromIso("2026-02-15")).tags.has("great-lent")).toBe(false);
    const mon = liturgicalContext(fixedFromIso("2026-02-16"));
    expect(mon.tags.has("great-lent")).toBe(true);
    expect(mon.tags.has("lent-weekday")).toBe(true);
    const sat = liturgicalContext(fixedFromIso("2026-02-21"));
    expect(sat.tags.has("great-lent")).toBe(true);
    expect(sat.tags.has("lent-weekday")).toBe(false);
  });
  it("Nativity feast is a feast of the Lord and not a fast", () => {
    const c = liturgicalContext(fixedFromIso("2027-01-07"));
    expect(c.tags.has("feast-lord")).toBe(true);
    expect(c.tags.has("fast-weekday")).toBe(false);
  });
  it("Kiahk 2026 begins 10 December", () => {
    expect(liturgicalContext(fixedFromIso("2026-12-09")).tags.has("kiahk")).toBe(false);
    expect(liturgicalContext(fixedFromIso("2026-12-10")).tags.has("kiahk")).toBe(true);
  });
  it("agricultural seasons", () => {
    expect(liturgicalContext(fixedFromIso("2026-08-01")).tags.has("agri-waters")).toBe(true);
    expect(liturgicalContext(fixedFromIso("2026-03-01")).tags.has("agri-airs")).toBe(true);
  });
  it("user toggles add tags", () => {
    const c = liturgicalContext(fixedFromIso("2026-11-29"), { bishop: true });
    expect(c.tags.has("bishop")).toBe(true);
  });
});
