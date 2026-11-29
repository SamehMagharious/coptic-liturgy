import { describe, expect, it } from "vitest";
import basil from "../../../content/liturgies/st-basil.json";
import { Liturgy } from "./schema";
import { evaluate } from "../conditions";
import { liturgicalContext } from "../calendar/context";
import { fixedFromIso } from "../calendar/coptic";

const KNOWN_TAGS = new Set([
  "sun", "mon", "tue", "wed", "thu", "fri", "sat", "adam-days", "watos-days",
  "great-lent", "lent-weekday", "holy-week", "pascha50", "kiahk", "nativity-fast", "apostles-fast",
  "jonah-fast", "nativity-theophany", "nayrouz", "fast-weekday", "feast-lord", "feast-cross",
  "feast-mary", "agri-waters", "agri-seeds", "agri-airs", "bishop", "monastery",
]);

describe("content: St. Basil", () => {
  const parsed = Liturgy.safeParse(basil);

  it("matches the schema", () => {
    if (!parsed.success) console.error(parsed.error.issues.slice(0, 5));
    expect(parsed.success).toBe(true);
  });

  const lit = Liturgy.parse(basil);
  const items = lit.sections.flatMap((s) => s.items);
  const blocks = items.flatMap((i) => i.blocks);

  it("has unique item and block ids", () => {
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    expect(new Set(blocks.map((b) => b.id)).size).toBe(blocks.length);
  });

  it("only uses known condition tags", () => {
    const conds = [...items.map((i) => i.when), ...blocks.map((b) => b.when)].filter(Boolean);
    for (const c of conds) {
      for (const t of [...(c!.all ?? []), ...(c!.any ?? []), ...(c!.none ?? [])]) {
        expect(KNOWN_TAGS, `unknown tag "${t}"`).toContain(t);
      }
    }
  });

  it("gives every people's part both Arabic and Coptic-Arabic text", () => {
    for (const b of blocks) {
      if (b.type === "text" && b.role === "people") {
        expect(b.ar.trim().length).toBeGreaterThan(0);
        expect(b.copAr.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("selects exactly one Offertory Alleluia on any given day", () => {
    const ids = ["alleluia-fai-pe", "alleluia-je-efmevi", "alleluia-lent"];
    const alleluias = items.filter((i) => ids.includes(i.id));
    for (const iso of ["2026-11-29", "2026-10-07", "2026-03-04", "2026-03-07", "2026-04-22"]) {
      const tags = liturgicalContext(fixedFromIso(iso)).tags;
      expect(alleluias.filter((i) => evaluate(i.when, tags)).length, iso).toBe(1);
    }
  });

  it("selects exactly one Pauline censer hymn on any given day", () => {
    const ids = ["tai-shori", "ti-shori", "ti-shori-lent"];
    const hymns = items.filter((i) => ids.includes(i.id));
    for (const iso of ["2026-11-29", "2026-10-07", "2026-03-04", "2026-03-07", "2026-09-27"]) {
      const tags = liturgicalContext(fixedFromIso(iso)).tags;
      expect(hymns.filter((i) => evaluate(i.when, tags)).length, iso).toBe(1);
    }
  });

  it("selects exactly one agricultural litany on any given day", () => {
    const ids = ["int-waters", "int-seeds", "int-airs"];
    const lits = items.filter((i) => ids.includes(i.id));
    for (let d = fixedFromIso("2026-01-01"); d < fixedFromIso("2027-01-01"); d += 5) {
      const tags = liturgicalContext(d).tags;
      expect(lits.filter((i) => evaluate(i.when, tags)).length).toBe(1);
    }
  });
});
