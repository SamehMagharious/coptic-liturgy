import { existsSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import basil from "../../../content/liturgies/st-basil.json";
import manifestJson from "../../../content/audio/st-basil.json";
import { Liturgy } from "../content/schema";
import { splitLines } from "./lines";
import { AudioManifest } from "./schema";

const lit = Liturgy.parse(basil);
const items = new Map(lit.sections.flatMap((s) => s.items).map((i) => [i.id, i]));
const order = [...items.keys()];

describe("audio manifest (st-basil)", () => {
  const m = AudioManifest.parse(manifestJson);

  it("is for this liturgy and has unique ids", () => {
    expect(m.liturgy).toBe(lit.id);
    expect(new Set(m.recordings.map((r) => r.id)).size).toBe(m.recordings.length);
  });

  it("points at existing items, cantors and audio files", () => {
    for (const r of m.recordings) {
      expect(items.has(r.item), r.id).toBe(true);
      expect(m.cantors[r.cantor], r.id).toBeDefined();
      const f = new URL(`../../../public/${r.src}`, import.meta.url);
      expect(existsSync(f), r.src).toBe(true);
      if (r.bytes) expect(statSync(f).size, r.src).toBe(r.bytes);
    }
  });

  it("has at most one recording per item, cantor and tune; ids say which", () => {
    const keys = m.recordings.map((r) => `${r.item}|${r.cantor}|${r.tone}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const r of m.recordings) {
      const expected = r.tone === "annual" ? `${r.item}.${r.cantor}` : `${r.item}.${r.cantor}.${r.tone}`;
      expect(r.id).toBe(expected);
    }
  });

  it("lists recordings in liturgy order", () => {
    const idx = m.recordings.map((r) => order.indexOf(r.item));
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
  });

  it("cues reference real blocks and lines, in time order", () => {
    for (const r of m.recordings) {
      const item = items.get(r.item)!;
      let last = -1;
      for (const c of r.cues) {
        const b = item.blocks.find((x) => x.id === c.block);
        expect(b?.type, `${r.id} ${c.block}`).toBe("text");
        if (b?.type === "text")
          expect(c.line, `${r.id} ${c.block}`).toBeLessThan(splitLines(c.lang === "ar" ? b.ar : b.copAr).length);
        expect(c.t, r.id).toBeGreaterThanOrEqual(last);
        expect(c.t, r.id).toBeLessThanOrEqual(r.duration);
        last = c.t;
      }
    }
  });
});
