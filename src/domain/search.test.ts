import { describe, expect, it } from "vitest";
import basil from "../../content/liturgies/st-basil.json";
import { Liturgy } from "./content/schema";
import { buildIndex, normalizeLight, search, skeleton } from "./search";

const index = buildIndex(Liturgy.parse(basil));
const ids = (q: string, opts = {}) => search(index, q, opts).map((r) => r.item.id);

describe("normalisation", () => {
  it("folds hamza and alef forms, tashkeel and ta marbuta", () => {
    expect(normalizeLight("أَبَانَا الَّذِي").text).toBe("ابانا الذي");
    expect(normalizeLight("إيريني باسي").text).toBe("ايريني باسي");
    expect(normalizeLight("صلاة").text).toBe("صلاه");
  });
  it("keeps a map back to the original text", () => {
    const n = normalizeLight("قُدُّوس");
    expect(n.text).toBe("قدوس");
    expect(n.map).toEqual([0, 2, 5, 6]);
  });
  it("reduces transliteration variants to one skeleton", () => {
    expect(skeleton("تين أوأوشت إمموك").text).toBe(skeleton("تين اوشت اموك").text);
    expect(skeleton("إيفول").text).toBe(skeleton("إيقول").text);
    expect(skeleton("ميطابانطون").text).toBe(skeleton("ميطا بانطون").text);
  });
});

describe("search", () => {
  it("finds items by English title", () => {
    expect(ids("axion")[0]).toBe("axion");
    expect(ids("lord's prayer")[0]).toBe("lords-prayer");
  });
  it("finds Arabic text regardless of hamza and tashkeel", () => {
    expect(ids("مستحق وعادل")).toContain("axion");
    expect(ids("ابانا الذي في السموات")[0]).toBe("lords-prayer");
  });
  it("finds Coptic-Arabic text with different spellings", () => {
    expect(ids("اجيوس اثاناتوس")).toContain("synaxarium-trisagion"); // source: آجيوس أثاناطوس
    expect(ids("ني شيروبيم")).toContain("ni-cherubim");
    expect(ids("كيريي اليسون").length).toBeGreaterThan(5);
  });
  it("matches words in any order", () => {
    expect(ids("القوات الملائكة")).toContain("axion"); // text: "…الملائكة … والقوات"
  });
  it("only matches separate words at word starts", () => {
    const r = search(index, "تين اوشت").find((x) => x.item.id === "aspasmos-adam");
    expect(r?.hits.some((h) => h.strength === "words")).not.toBe(true);
  });
  it("loose matches start at a word, not inside one", () => {
    const top = search(index, "تين اوشت")[0]!;
    expect(top.hits[0]!.snippet).toContain("تين");
    expect(search(index, "تين اوشت").find((r) => r.item.id === "psalm-150")?.hits.some((h) => h.snippet.includes("ميتنيشت"))).not.toBe(true);
  });
  it("can restrict to the people's parts", () => {
    const people = search(index, "السلام للكل", { peopleOnly: true });
    expect(people.every((r) => r.hits.every((h) => h.role === "people"))).toBe(true);
  });
  it("returns highlight ranges that point at the matched text", () => {
    const r = search(index, "مستحق وعادل").find((x) => x.item.id === "axion")!;
    const h = r.hits.find((x) => x.field === "ar")!;
    const [s, e] = h.ranges[0]!;
    expect(normalizeLight(h.snippet.slice(s, e)).text).toBe("مستحق وعادل");
  });
  it("ignores queries that are too short", () => {
    expect(search(index, "ا")).toEqual([]);
    expect(search(index, "  ")).toEqual([]);
  });
});
