import { describe, expect, it } from "vitest";
import basil from "../../../content/liturgies/st-basil.json";
import { Liturgy } from "../content/schema";
import { buildLayout } from "./layout";
import type { TokenText } from "./data";
import fcTokens from "../../../content/locate/st-basil.fc-ar.tokens.json";
import { buildWordLexicon, buildWordText, levSim, normWord, WordSpotter, type WordLexicon } from "./words";

/** A hand-made lexicon (same as the lab check: lab/wordspot/ws.py on these words gives the numbers below). */
function toyLexicon(): WordLexicon {
  const words = ["السلام", "لجميعكم", "والمحبه", "الله", "الاب", "السلام", "مع", "روحك", "امين", "الله"];
  const wseg = [0, 0, 0, 1, 1, 1, 2, 2, 2, 3];
  const types = Array.from(new Set(words)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const tix = new Map(types.map((t, i) => [t, i]));
  const wtype = Int32Array.from(words, (w) => tix.get(w)!);
  const cnt = new Float64Array(types.length);
  for (const t of wtype) cnt[t]!++;
  return { types, wtype, wseg: Int32Array.from(wseg), idf: Float32Array.from(cnt, (c) => Math.log(words.length / c)) };
}
const close = (a: ArrayLike<number>, b: number[]) => {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < b.length; i++) expect(a[i]!).toBeCloseTo(b[i]!, 4);
};

describe("word normalization and similarity", () => {
  it("normalizes like the lab", () => {
    expect(normWord("بِسْمِ")).toBe("بسم");
    expect(normWord("الآبِ")).toBe("الاب");
    expect(normWord("أُمِّنَا")).toBe("امنا");
    expect(normWord("القِدِّيسَةِ")).toBe("القديسه");
    expect(normWord("مُوسَى")).toBe("موسي");
    expect(normWord("abc")).toBe("");
  });
  it("normalized Levenshtein similarity matches rapidfuzz", () => {
    const row = new Int32Array(64);
    expect(levSim("روحكم", "روحك", row)).toBeCloseTo(0.8, 6);
    expect(levSim("سلام", "السلام", row)).toBeCloseTo(2 / 3, 6);
    expect(levSim("والمحبه", "المحبه", row)).toBeCloseTo(6 / 7, 6);
    expect(levSim("abc", "xyz", row)).toBe(0);
  });
});

describe("Smith–Waterman word alignment (lab swalign.c)", () => {
  const sp = new WordSpotter(toyLexicon());
  it("scores ordered runs and cancels reversed-order chance", () => {
    close(sp.segScores(["لجميعكم", "والمحبه"], 4)!, [2.30258, 2.45258, 2.45258, 2.45258]);
    close(sp.segScores(["السلام", "مع", "روحكم"], 4)!, [0, 0, 3.58967, 3.73967]);
    // the right words in the wrong order: the reversed null cancels them
    close(sp.segScores(["روحك", "مع"], 4)!, [0, 0, 0, 0]);
    close(sp.segScores(["كلام", "فارغ", "الله"], 4)!, [0, 1, 1, 1]);
    // too far from any liturgy word (similarity 0.67 < 0.72)
    close(sp.segScores(["سلام"], 4)!, [0, 0, 0, 0]);
    expect(sp.segScores([], 4)).toBeNull();
  });
  it("reports the best-matching liturgy word", () => {
    expect(sp.bestType("روحكم")).toBe("روحك");
    expect(sp.bestType("سلام")).toBeNull();
  });
});

describe("liturgy word lexicon", () => {
  it("places today's Arabic and Coptic words on the layout's segments", () => {
    const lit = Liturgy.parse(basil);
    const order = lit.sections.flatMap((s) => s.items.map((i) => i.id));
    const pos = new Map(order.map((k, i) => [k, i]));
    const durations = Object.fromEntries(order.map((k) => [k, 60]));
    const layout = buildLayout({ text: fcTokens as unknown as TokenText, pos, active: order, durations, fractionSeasons: new Set(), seg: 10 });
    const wt = buildWordText(lit, [{ season: "any", anyTime: true, ar: "يا الله الآب ضابط الكل" }]);
    const lex = buildWordLexicon(layout, wt, new Set());
    expect(lex.wtype.length).toBeGreaterThan(5000);
    expect(lex.types.length).toBeLessThan(lex.wtype.length);
    // every word sits in a segment of its part, in liturgy order
    for (let j = 1; j < lex.wseg.length; j++) expect(layout.segItem[lex.wseg[j]!]!).toBeGreaterThanOrEqual(layout.segItem[lex.wseg[j - 1]!]!);
    expect(lex.types).toContain("ضابط");
  });
});
