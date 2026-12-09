import { describe, expect, it } from "vitest";
import { copticEaster, CopticMonth as M, fixedFromCoptic, fixedFromGregorian } from "./coptic";
import { liturgicalContext } from "./context";
import { toneForDay } from "./tone";
import { pickRecording, tonesOf } from "../audio/repository";
import type { Recording } from "../audio/schema";

const g = (y: number, m: number, d: number) => liturgicalContext(fixedFromGregorian({ year: y, month: m, day: d }));
const cop = (year: number, month: number, day: number) => liturgicalContext(fixedFromCoptic({ year, month, day }));
const fromEaster = (y: number, rel: number) => liturgicalContext(copticEaster(y) + rel);

describe("toneForDay", () => {
  it("Nativity, Circumcision and Theophany are joyful", () => {
    expect(toneForDay(g(2026, 1, 7))).toBe("joyful"); // 29 Kiahk
    expect(toneForDay(cop(1742, M.Tobi, 6))).toBe("joyful");
    expect(toneForDay(cop(1742, M.Tobi, 11))).toBe("joyful");
    expect(toneForDay(cop(1742, M.Tobi, 13))).toBe("joyful"); // Cana
  });
  it("the days between Circumcision and Theophany fall back to annual", () => {
    expect(toneForDay(cop(1742, M.Tobi, 8))).not.toBe("joyful");
  });
  it("Kiahk month is Kiahk tune, including its Sundays", () => {
    // 2026-12-20 is a Sunday in Kiahk 1743
    const d = g(2026, 12, 20);
    expect(d.coptic.month).toBe(M.Koiak);
    expect(d.weekday).toBe(0);
    expect(toneForDay(d)).toBe("kiahk");
  });
  it("Holy Fifty Days are joyful (a Sunday after the Resurrection)", () => {
    expect(toneForDay(fromEaster(2026, 0))).toBe("joyful");
    expect(toneForDay(fromEaster(2026, 14))).toBe("joyful");
  });
  it("Palm Sunday has its own tune; Holy Week is sorrowful", () => {
    expect(toneForDay(fromEaster(2026, -7))).toBe("palm");
    expect(toneForDay(fromEaster(2026, -3))).toBe("sorrowful"); // Covenant Thursday
    expect(toneForDay(fromEaster(2026, -1))).toBe("annual"); // Bright Saturday: mixed, no single tune
  });
  it("Great Lent is lenten, weekdays and weekends", () => {
    const wed = fromEaster(2026, -25); // a Wednesday in Lent
    expect(wed.weekday).toBe(3);
    expect(toneForDay(wed)).toBe("lenten");
    const sat = fromEaster(2026, -22);
    expect(sat.weekday).toBe(6);
    expect(toneForDay(sat)).toBe("lenten");
  });
  it("Fast and Feast of Jonah are lenten", () => {
    expect(toneForDay(fromEaster(2026, -69))).toBe("lenten");
    expect(toneForDay(fromEaster(2026, -66))).toBe("lenten"); // Feast of Jonah (Thursday)
    expect(toneForDay(fromEaster(2026, -65))).not.toBe("lenten");
  });
  it("Nayrouz until the Cross is joyful; the Cross feasts use the Palm Sunday tune", () => {
    expect(toneForDay(cop(1743, M.Thout, 1))).toBe("joyful");
    expect(toneForDay(cop(1743, M.Thout, 16))).toBe("joyful");
    expect(toneForDay(cop(1743, M.Thout, 17))).toBe("palm");
    expect(toneForDay(cop(1743, M.Thout, 19))).toBe("palm");
    expect(toneForDay(cop(1742, M.Paremhat, 10))).toBe("palm");
    expect(toneForDay(cop(1743, M.Thout, 25))).toBe("annual");
  });
  it("an ordinary day is annual", () => {
    expect(toneForDay(cop(1742, M.Epip, 20))).toBe("annual");
  });
});

const rec = (id: string, tone: Recording["tone"]): Recording => ({
  id, item: "x", cantor: "ayad", tone, src: `audio/${id}.mp3`, duration: 10, cuesSource: "auto", cues: [],
});

describe("pickRecording", () => {
  const recs = [rec("x.annual", "annual"), rec("x.joyful", "joyful"), rec("x.kiahk", "kiahk")];
  it("prefers the day's tune", () => {
    expect(pickRecording(recs, "joyful")).toMatchObject({ recording: { id: "x.joyful" }, matched: true, chosen: false });
  });
  it("falls back to annual, then to the first", () => {
    expect(pickRecording(recs, "lenten")).toMatchObject({ recording: { id: "x.annual" }, matched: false });
    expect(pickRecording([rec("y.k", "kiahk")], "lenten")).toMatchObject({ recording: { id: "y.k" }, matched: false });
  });
  it("an explicit choice wins", () => {
    expect(pickRecording(recs, "joyful", "x.kiahk")).toMatchObject({ recording: { id: "x.kiahk" }, chosen: true });
    expect(pickRecording(recs, "joyful", "gone")).toMatchObject({ recording: { id: "x.joyful" }, chosen: false });
  });
  it("lists tunes in a fixed order", () => {
    expect(tonesOf([recs[2]!, recs[0]!, recs[0]!])).toEqual(["annual", "kiahk"]);
  });
  it("no recordings → null", () => expect(pickRecording([], "annual")).toBeNull());
});
