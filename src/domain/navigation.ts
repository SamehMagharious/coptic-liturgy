import type { Item, Liturgy, Section } from "./content/schema";
import type { Tag } from "./calendar/context";
import { evaluate } from "./conditions";

export interface PlacedItem {
  item: Item;
  section: Section;
  active: boolean; // its condition holds for the selected day
}

/** Every item in order, flagged with whether it is said on the selected day. */
export function placeItems(liturgy: Liturgy, tags: ReadonlySet<Tag>): PlacedItem[] {
  return liturgy.sections.flatMap((section) =>
    section.items.map((item) => ({ item, section, active: evaluate(item.when, tags) })),
  );
}

/** Next / previous item that is said today, for the follow-along bar. */
export function step(placed: PlacedItem[], currentId: string | null, dir: 1 | -1): string | null {
  const active = placed.filter((p) => p.active);
  if (active.length === 0) return null;
  const idx = active.findIndex((p) => p.item.id === currentId);
  if (idx === -1) {
    // current item is hidden today (or unset): find the nearest active one in document order
    const pos = placed.findIndex((p) => p.item.id === currentId);
    if (pos === -1) return active[0]!.item.id;
    const after = placed.slice(pos + 1).find((p) => p.active);
    const before = [...placed.slice(0, pos)].reverse().find((p) => p.active);
    return (dir === 1 ? after ?? before : before ?? after)!.item.id;
  }
  const next = active[Math.min(active.length - 1, Math.max(0, idx + dir))]!;
  return next.item.id;
}
