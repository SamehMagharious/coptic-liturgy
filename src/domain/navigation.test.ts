import { describe, expect, it } from "vitest";
import { step, PlacedItem } from "./navigation";

const mk = (id: string, active: boolean) =>
  ({ item: { id } as PlacedItem["item"], section: {} as PlacedItem["section"], active }) as PlacedItem;

describe("step", () => {
  const placed = [mk("a", true), mk("b", false), mk("c", true), mk("d", true)];
  it("starts at the first active item", () => expect(step(placed, null, 1)).toBe("a"));
  it("skips items not said today", () => expect(step(placed, "a", 1)).toBe("c"));
  it("goes back", () => expect(step(placed, "c", -1)).toBe("a"));
  it("stops at the ends", () => {
    expect(step(placed, "d", 1)).toBe("d");
    expect(step(placed, "a", -1)).toBe("a");
  });
  it("recovers from an inactive current item", () => {
    expect(step(placed, "b", 1)).toBe("c");
    expect(step(placed, "b", -1)).toBe("a");
  });
});
