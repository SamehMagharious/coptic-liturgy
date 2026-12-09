import { describe, expect, it } from "vitest";
import basil from "../../../content/liturgies/st-basil.json";
import manifestJson from "../../../content/audio/st-basil.json";
import { Liturgy } from "../content/schema";
import {
  cueAt,
  cueIndexAt,
  effectiveCues,
  evenCues,
  formatTime,
  itemLines,
  lineKey,
  markNext,
  sameLine,
  mergeDraft,
  nextToMark,
  timeOfLine,
} from "./cues";
import { splitLines } from "./lines";
import { recordingsFor } from "./repository";
import { AudioManifest } from "./schema";

const lit = Liturgy.parse(basil);
const items = new Map(lit.sections.flatMap((s) => s.items).map((i) => [i.id, i]));
const manifest = AudioManifest.parse(manifestJson);

describe("manifest", () => {
  it("validates and points at real items, blocks and lines", () => {
    for (const r of manifest.recordings) {
      const item = items.get(r.item);
      expect(item, r.id).toBeDefined();
      expect(manifest.cantors[r.cantor], r.id).toBeDefined();
      const lines = new Set(itemLines(item!).map((l) => lineKey(l)));
      for (const b of item!.blocks)
        if (b.type === "text") splitLines(b.ar).forEach((_, i) => lines.add(lineKey({ block: b.id, line: i, lang: "ar" })));
      for (const c of r.cues) expect(lines.has(lineKey(c)), `${r.id} ${lineKey(c)}`).toBe(true);
      for (let i = 1; i < r.cues.length; i++) expect(r.cues[i]!.t).toBeGreaterThanOrEqual(r.cues[i - 1]!.t);
      for (const c of r.cues) expect(c.t).toBeLessThanOrEqual(r.duration + 0.5);
    }
  });
  it("finds recordings by item", () => {
    expect(recordingsFor(manifest, "tai-shori").map((r) => r.cantor)).toContain("ayad");
    expect(recordingsFor(manifest, "no-such-item")).toEqual([]);
  });
});

describe("lines", () => {
  it("splits on punctuation and long runs", () => {
    expect(splitLines("أ ب. ج د، هـ")).toEqual(["أ ب.", "ج د،", "هـ"]);
    const long = Array.from({ length: 17 }, (_, i) => `w${i}`).join(" ");
    const parts = splitLines(long);
    expect(parts.length).toBe(3);
    expect(parts.join(" ")).toBe(long);
    expect(Math.max(...parts.map((p) => p.split(" ").length))).toBeLessThanOrEqual(8);
  });
  it("gives every item's Coptic lines in order", () => {
    const ls = itemLines(items.get("tai-shori")!);
    expect(ls.length).toBeGreaterThan(2);
    expect(ls[0]).toMatchObject({ line: 0 });
  });
});

describe("cues", () => {
  const lines = [
    { block: "a", line: 0 },
    { block: "a", line: 1 },
    { block: "b", line: 0 },
  ];
  const cues = evenCues(lines, 30); // 0, 10, 20

  it("binary-searches the current line", () => {
    expect(cueAt(cues, -1)).toBeNull();
    expect(cueAt(cues, 0)).toMatchObject({ block: "a", line: 0 });
    expect(cueAt(cues, 9.99)).toMatchObject({ block: "a", line: 0 });
    expect(cueAt(cues, 10)).toMatchObject({ block: "a", line: 1 });
    expect(cueAt(cues, 999)).toMatchObject({ block: "b", line: 0 });
    expect(cueIndexAt([], 5)).toBe(-1);
    expect(timeOfLine(cues, { block: "b", line: 0 })).toBe(20);
    expect(timeOfLine(cues, { block: "z", line: 0 })).toBeNull();
  });

  it("prefers manual overrides", () => {
    const manual = [{ block: "a", line: 0, t: 3 }];
    expect(effectiveCues(cues, manual)).toEqual(manual);
    expect(effectiveCues(cues, [])).toEqual(cues);
    expect(effectiveCues(cues, null)).toEqual(cues);
  });

  it("tap-along marks lines in order and never goes back in time", () => {
    let d = markNext(lines, [], 2);
    d = markNext(lines, d, 1); // tapped "earlier" → clamped
    expect(d.map((c) => [c.block, c.line, c.t])).toEqual([
      ["a", 0, 2],
      ["a", 1, 2],
    ]);
    expect(nextToMark(lines, d)).toEqual({ block: "b", line: 0 });
    d = markNext(lines, d, 25);
    expect(nextToMark(lines, d)).toBeNull();
    expect(markNext(lines, d, 26)).toHaveLength(3);
  });

  it("keeps automatic timings after a partial tap-along", () => {
    const draft = [{ block: "a", line: 0, t: 1 }];
    const merged = mergeDraft(lines, draft, cues);
    expect(merged.map((c) => c.t)).toEqual([1, 10, 20]);
    // base cue for a later line that is before the last tap is dropped
    expect(mergeDraft(lines, [{ block: "a", line: 0, t: 15 }], cues).map((c) => c.t)).toEqual([15, 20]);
    expect(mergeDraft(lines, [], cues)).toEqual(cues);
  });

  it("formats time", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(65.4)).toBe("1:05");
    expect(formatTime(NaN)).toBe("0:00");
  });
});

describe("Arabic passes and repeats", () => {
  const cues = [
    { t: 0, block: "b1", line: 0 },
    { t: 10, block: "b1", line: 1 },
    { t: 20, block: "b1", line: 0, lang: "ar" as const },
    { t: 30, block: "b1", line: 1, lang: "ar" as const },
    { t: 40, block: "b1", line: 0 },
  ];
  it("tells Coptic and Arabic lines apart", () => {
    expect(sameLine({ block: "b1", line: 0 }, { block: "b1", line: 0, lang: "cop" })).toBe(true);
    expect(sameLine({ block: "b1", line: 0 }, { block: "b1", line: 0, lang: "ar" })).toBe(false);
    expect(lineKey({ block: "b1", line: 2, lang: "ar" })).toBe("b1#ar#2");
    expect(lineKey({ block: "b1", line: 2 })).toBe("b1#2");
  });
  it("follows the text back to the start on a repeat", () => {
    expect(cueAt(cues, 25)).toMatchObject({ line: 0, lang: "ar" });
    expect(cueAt(cues, 45)).toMatchObject({ line: 0 });
    expect(timeOfLine(cues, { block: "b1", line: 1, lang: "ar" })).toBe(30);
  });
  it("keeps automatic Arabic cues after a tap-along draft", () => {
    const lines = [{ block: "b1", line: 0 }, { block: "b1", line: 1 }];
    const merged = mergeDraft(lines, [{ t: 1, block: "b1", line: 0 }, { t: 11, block: "b1", line: 1 }], cues);
    expect(merged.map((c) => c.t)).toEqual([1, 11, 20, 30]);
  });
});
