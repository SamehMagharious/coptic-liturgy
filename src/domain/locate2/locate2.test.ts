import { describe, expect, it } from "vitest";
import { buildLayout, roundHalfEven } from "./layout";
import { Locator2 } from "./locator";
import { spot } from "./spot";
import { PosTracker, quantile } from "./tracker";
import { decodeTokens, type TokenText } from "./data";
import { fractionSeasonsFor } from "./seasons";
import { liturgicalContext } from "../calendar/context";
import { fixedFromGregorian } from "../calendar/coptic";

const b64 = (xs: number[]) => btoa(String.fromCharCode(...xs.flatMap((x) => [x & 255, x >> 8])));

/** log-posteriors where frame t strongly prefers token seq[t] (0 = blank) */
function frames(seq: number[], V: number): Float32Array {
  const lp = new Float32Array(seq.length * V).fill(Math.log(0.01 / (V - 1)));
  seq.forEach((k, t) => (lp[t * V + k] = Math.log(0.99)));
  return lp;
}

describe("spot", () => {
  it("scores the stretch that was heard highest, a bonus per token entered", () => {
    const V = 6;
    const lp = frames([0, 3, 3, 0, 4, 5, 0], V);
    const tok = [1, 2, 3, 4, 5, 1];
    const out = new Float32Array(tok.length);
    spot(lp, 7, V, tok, 2, out);
    // the path 3,4,5 enters three tokens with zero cost: 3 × delta = 6 at token "5"
    expect(out[4]).toBeCloseTo(6, 4);
    expect(out[4]!).toBeGreaterThan(out[1]!);
    expect(out[4]!).toBeGreaterThan(out[5]!);
    // token "3" heard on its own: one bonus
    expect(out[2]).toBeCloseTo(2, 4);
  });
  it("repeated identical tokens need a blank between them", () => {
    const V = 3;
    const out = new Float32Array(2);
    spot(frames([1, 1, 1], V), 3, V, [1, 1], 2, out);
    expect(out[1]).toBeCloseTo(2, 4); // second "1" can only start fresh: one bonus
    spot(frames([1, 0, 1], V), 3, V, [1, 1], 2, out);
    expect(out[1]).toBeCloseTo(4, 4);
  });
});

describe("helpers", () => {
  it("rounds like Python", () => {
    expect([0.5, 1.5, 2.5, 2.4, 2.6, 62.5].map(roundHalfEven)).toEqual([0, 2, 2, 2, 3, 62]);
  });
  it("decodes base64 uint16 tokens", () => {
    expect(Array.from(decodeTokens(b64([1, 300, 1024])))).toEqual([1, 300, 1024]);
  });
  it("quantile matches numpy's linear rule", () => {
    expect(quantile(Float64Array.from([1, 2, 3, 4]), 0.5)).toBeCloseTo(2.5);
    expect(quantile(Float64Array.from([0, 10]), 0.99)).toBeCloseTo(9.9);
  });
});

// A toy liturgy: 12 parts, each with its own 3 tokens
const order = Array.from({ length: 12 }, (_, i) => `p${i}`);
const toy: TokenText = {
  model: "fc-ar",
  fields: ["ar", "cop"],
  main: "ar",
  items: Object.fromEntries(order.map((k, i) => [k, { w: [10], t: [[b64([3 * i + 1, 3 * i + 2, 3 * i + 3]), ""]] }])),
  alts: {},
};
const durations = Object.fromEntries(order.map((k) => [k, 30]));
const V = 37;
const hear = (part: number) => frames([0, 3 * part + 1, 3 * part + 2, 3 * part + 3, 0].flatMap((x) => [x, x, x]), V);

describe("layout", () => {
  it("places tokens on segments by position inside their part", () => {
    const pos = new Map(order.map((k, i) => [k, i]));
    const L = buildLayout({ text: toy, pos, active: order, durations, fractionSeasons: new Set() });
    expect(L.segItem.length).toBe(36); // 30 s / 10 s = 3 segments each
    expect(Array.from(L.tseg.slice(0, 3))).toEqual([0, 1, 2]);
    expect(Array.from(L.tseg.slice(3, 6))).toEqual([3, 4, 5]);
  });
});

describe("Locator2", () => {
  const make = (nullQ = 0.5) =>
    new Locator2({
      model: "fc-ar",
      order,
      activeItemIds: order,
      tokens: toy,
      durations,
      fractionSeasons: new Set(),
      params: { delta: 6, K: 10, margin: 0, nullQ }, // few segments: the 99th percentile would be about the best one
    });
  it("goes listening → probable/confirmed on consistent evidence for one part", () => {
    const loc = make();
    expect(loc.state().kind).toBe("listening");
    const kinds: string[] = [];
    for (let i = 0; i < 6; i++) kinds.push(loc.update(hear(2), 15, V, 1.5).kind); // 15 frames = 10 s
    expect(kinds.at(-1)).toBe("confirmed");
    expect(loc.candidates[0]!.itemId).toBe("p2");
  });
  it("starts near a tapped part, with no off-script state", () => {
    const loc = make();
    loc.reset("p7");
    expect(loc.offScript).toBe(0);
    const s = loc.update(hear(8), 15, V, 1.5);
    expect(s.top[0]!.itemId).toBe("p8");
  });
  it("evidence that fits nothing leaves it listening / off-script, never confirmed", () => {
    const loc = make(0.99);
    const flat = new Float32Array(15 * V).fill(Math.log(1 / V));
    for (let i = 0; i < 10; i++) {
      const st = loc.update(flat, 15, V, 1.5);
      expect(st.kind).not.toBe("confirmed");
    }
    expect(loc.offScript).toBeGreaterThan(0.1);
  });
  it("tracker mass stays normalized", () => {
    const pos = new Map(order.map((k, i) => [k, i]));
    const L = buildLayout({ text: toy, pos, active: order, durations, fractionSeasons: new Set() });
    const tr = new PosTracker(L, { nullQ: 0.99 });
    for (let i = 0; i < 20; i++) tr.step(i % 3 ? null : Float64Array.from({ length: 36 }, (_, s) => (s === 4 ? 1 : 0)));
    const tot = tr.itemMass(12).reduce((a, x) => a + x, 0) + tr.n;
    expect(tot).toBeGreaterThan(0.99);
    expect(tot).toBeLessThan(1.01);
  });
});

describe("fraction seasons", () => {
  const ctx = (y: number, m: number, d: number) => liturgicalContext(fixedFromGregorian({ year: y, month: m, day: d }));
  it("Holy Fifty Days and Easter", () => {
    expect(fractionSeasonsFor(ctx(2026, 4, 12)).has("pascha")).toBe(true); // Easter 2026
    expect(fractionSeasonsFor(ctx(2026, 5, 10)).has("pascha50")).toBe(true);
    expect(fractionSeasonsFor(ctx(2026, 5, 10)).has("pascha")).toBe(false);
  });
  it("Great Lent weekday vs Sunday, and an ordinary day", () => {
    expect(fractionSeasonsFor(ctx(2026, 3, 4)).has("lent")).toBe(true);
    expect(fractionSeasonsFor(ctx(2026, 3, 8)).has("lent-sunday")).toBe(true);
    expect(fractionSeasonsFor(ctx(2026, 10, 14)).size).toBe(0);
  });
});
