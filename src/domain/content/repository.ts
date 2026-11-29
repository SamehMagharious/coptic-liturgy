/**
 * Content repository. Liturgies are loaded lazily (one JS chunk each) so adding
 * the Gregorian or Cyrillic liturgy later does not grow the initial download.
 * A future version can fetch updated content from a server and cache it on device
 * behind this same interface.
 */
import { Liturgy } from "./schema";

const loaders = {
  "st-basil": () => import("../../../content/liturgies/st-basil.json"),
} satisfies Record<string, () => Promise<{ default: unknown }>>;

export type LiturgyId = keyof typeof loaders;

export const LITURGIES: { id: LiturgyId; title: { ar: string; en: string } }[] = [
  { id: "st-basil", title: { ar: "القداس الباسيلي", en: "Liturgy of St. Basil" } },
];

const cache = new Map<LiturgyId, Promise<Liturgy>>();

export function loadLiturgy(id: LiturgyId): Promise<Liturgy> {
  let p = cache.get(id);
  if (!p) {
    p = loaders[id]().then((m) => Liturgy.parse(m.default));
    cache.set(id, p);
  }
  return p;
}
