import { describe, expect, it } from "vitest";
import basil from "../../../content/liturgies/st-basil.json";
import extras from "../../../content/locate/st-basil.en.json";
import { Liturgy } from "../content/schema";
import { buildLocateIndex } from "./match";
import { followDecision, ListenSession } from "./session";

const lit = Liturgy.parse(basil);
const index = buildLocateIndex(lit, extras as Record<string, string[]>);
const ids = lit.sections.flatMap((s) => s.items.map((i) => i.id));

describe("ListenSession", () => {
  it("finds the Reconciliation prayer from Arabic speech within a couple of ticks", () => {
    const s = new ListenSession(index, ids, { kind: "around", itemId: "creed" });
    s.addFinal("يا الله العظيم الأبدي الذي جبل الإنسان على غير فساد");
    s.addFinal("والموت الذي دخل إلى العالم بحسد إبليس هدمته");
    let u = s.tick();
    s.addFinal("بالظهور المحيي الذي لابنك الوحيد الجنس ربنا وإلهنا ومخلصنا يسوع المسيح");
    u = s.tick();
    expect(u.best.itemId).toBe("reconciliation");
    expect(u.confident).toBe(true);
  });

  it("finds an English part with no idea where we are", () => {
    const s = new ListenSession(index, ids, { kind: "anywhere" });
    s.addFinal("Our Father who art in heaven, hallowed be Thy name, Thy kingdom come");
    s.tick();
    s.addFinal("give us this day our daily bread and forgive us our trespasses");
    const u = s.tick();
    expect(u.best.itemId).toBe("lords-prayer");
  });

  it("silence only drifts the belief and is not counted as heard", () => {
    const s = new ListenSession(index, ids, { kind: "around", itemId: "axion" });
    const u = s.tick();
    expect(u.heardSomething).toBe(false);
    expect(u.confident).toBe(false);
  });

  it("uses a partial when no final arrived, without counting it twice", () => {
    const s = new ListenSession(index, ids, { kind: "anywhere" });
    s.setPartial("Our Father who art in heaven hallowed be Thy name");
    expect(s.tick().heardSomething).toBe(true);
    s.addFinal("Our Father who art in heaven hallowed be Thy name");
    expect(s.tick().heardSomething).toBe(false); // already counted
  });

  it("keeps a short transcript for display", () => {
    const s = new ListenSession(index, ids, { kind: "anywhere" });
    s.addFinal("hello");
    s.setPartial("world");
    expect(s.recent()).toBe("hello world");
  });
});

describe("followDecision", () => {
  const a = ["p1", "p2", "p3", "p4", "p5", "p6"];
  const u = (itemId: string, confident = true) => ({ best: { itemId, p: 0.8 }, confident });
  it("stays when not confident or unchanged", () => {
    expect(followDecision(a, "p1", u("p3", false))).toBe("stay");
    expect(followDecision(a, "p2", u("p2"))).toBe("stay");
  });
  it("moves on small forward steps", () => expect(followDecision(a, "p1", u("p4"))).toBe("move"));
  it("asks before a big jump or going back", () => {
    expect(followDecision(a, "p1", u("p6"))).toBe("ask");
    expect(followDecision(a, "p4", u("p2"))).toBe("ask");
  });
  it("asks when there is no current position", () => expect(followDecision(a, null, u("p3"))).toBe("ask"));
});
