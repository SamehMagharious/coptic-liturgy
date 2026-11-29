import type { Condition } from "./content/schema";
import type { Tag } from "./calendar/context";

export function evaluate(cond: Condition | undefined, tags: ReadonlySet<Tag>): boolean {
  if (!cond) return true;
  if (cond.all && !cond.all.every((t) => tags.has(t))) return false;
  if (cond.any && !cond.any.some((t) => tags.has(t))) return false;
  if (cond.none && cond.none.some((t) => tags.has(t))) return false;
  return true;
}
