import { describe, expect, it } from "vitest";
import basil from "../../../content/liturgies/st-basil.json";
import { Liturgy } from "../content/schema";
import { Belief, buildLocateIndex, cleanHeard, loadLocateExtras, scoreHeard } from "./index";
import { englishWords, features } from "./text";

const lit = Liturgy.parse(basil);
const order = lit.sections.flatMap((s) => s.items.map((i) => i.id));
const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0];

describe("cleanHeard", () => {
  it("drops stretched-vowel words and immediate repeats", () => {
    expect(cleanHeard("آه آه آه آآآآآ كيريي كيريي اليسون")).toBe("آه كيريي اليسون");
  });
  it("drops a window made of one or two words repeating", () => {
    expect(cleanHeard("وراءة أسرع وراءة أسرع وراءة أسرع وراءة أسرع")).toBe("");
  });
  it("keeps one copy of a repeated phrase", () => {
    expect(cleanHeard("ونحن يكون هناك محاولة ونحن يكون هناك محاولة ونحن يكون هناك محاولة")).toBe("ونحن يكون هناك محاولة");
  });
  it("shortens letters stretched three or more times", () => {
    expect(cleanHeard("تو نااااااا هنا")).toBe("تو نا هنا");
  });
});

describe("features", () => {
  it("folds older English and light suffixes", () => {
    expect(englishWords("Thy kingdom cometh, blessed art thou")).toEqual(["your", "kingdom", "cometh", "bless", "are", "you"]); // "cometh" too short to stem (as in the Python)
  });
  it("uses consonant trigrams for Arabic script", () => {
    const f = features("تين أوأوشت إمموك");
    expect(f.has("تنش")).toBe(true);
  });
});

describe("scoreHeard", () => {
  const index = buildLocateIndex(lit);
  it("returns nothing for too little text", () => {
    expect(scoreHeard(index, "آمين").size).toBe(0);
    expect(scoreHeard(index, "آه آه آه آه آه آه").size).toBe(0);
  });
  it("finds an Arabic prayer as heard by a recognizer", () => {
    // Reconciliation prayer, recognizer output from a recorded liturgy
    const s = scoreHeard(index, "والموت اللزيد خلى إلى العالم بحسد إبليس هدمته بالزور المحيل اللزين ابنك الوحيد الجنس");
    expect(top(s)).toBe("reconciliation");
  });
  it("finds Coptic from Arabic-letter sound-alikes", () => {
    const s = scoreHeard(index, "آغيو سشيروز آغيو ساغاناتوز وإكبرثينه جنث يسأل إصوني مانز آغيوز");
    expect(top(s)).toBe("synaxarium-trisagion");
  });
  it("finds English, tolerating thee/thy wording", async () => {
    const full = buildLocateIndex(lit, await loadLocateExtras("st-basil"));
    const s = scoreHeard(full, "Our Father who art in heaven, hallowed be thy name, thy kingdom come, thy will be done");
    expect(top(s)).toBe("lords-prayer");
  });
  it("scores are within [0, 1]", () => {
    const s = scoreHeard(index, "يا رب ارحم يا رب ارحم السلام للكل ولروحك أيضا");
    for (const v of s.values()) {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
});

describe("Belief", () => {
  const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];
  it("starts where told and is confident there", () => {
    const B = new Belief(ids);
    B.startAt("c");
    expect(B.best().itemId).toBe("c");
    expect(B.confidence("c")).toBeGreaterThan(0.99);
  });
  it("drifts forward through silence and loses confidence", () => {
    const B = new Belief(ids);
    B.startAt("b");
    for (let i = 0; i < 3; i++) B.step(null);
    const pos = ids.indexOf(B.best().itemId);
    expect(pos).toBeGreaterThanOrEqual(1);
    expect(B.confidence(B.best().itemId)).toBeLessThan(0.99);
  });
  it("moves to a part that matches strongly", () => {
    const B = new Belief(ids);
    B.startAt("a");
    B.step(new Map([["c", 0.8]]));
    expect(B.best().itemId).toBe("c");
  });
  it("recovers from a wrong start when evidence keeps pointing elsewhere", () => {
    const B = new Belief(ids);
    B.startAt("f");
    for (let i = 0; i < 4; i++) B.step(new Map([["c", 0.6]]));
    expect(B.best().itemId).toBe("c");
  });
  it("ignores parts outside its state space and empty maps", () => {
    const B = new Belief(ids);
    B.startAt("d");
    B.step(new Map([["zzz", 1]]));
    B.step(new Map());
    expect(["d", "e", "f"]).toContain(B.best().itemId);
  });
  it("startAround spreads the start; startUniform resets", () => {
    const B = new Belief(ids);
    B.startAround("d", 1, 2);
    expect(B.confidence("e", 1)).toBeCloseTo(0.75, 2);
    B.startUniform();
    expect(B.top(3).map((x) => x.p)).toEqual([1 / 8, 1 / 8, 1 / 8]);
  });
  it("top lists parts best first", () => {
    const B = new Belief(order);
    B.startAt(order[10]!, 1);
    const t = B.top(3);
    expect(t[0]!.p).toBeGreaterThanOrEqual(t[1]!.p);
    expect(t).toHaveLength(3);
  });
});
