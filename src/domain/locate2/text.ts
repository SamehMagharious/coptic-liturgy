/**
 * Text evidence for the v2 engine: words heard (greedy-decoded by the acoustic model) scored against every part with
 * the v1 matcher's index, as "weak evidence" — a few words count for little, so short common phrases (Amen, Kyrie)
 * cannot pull the tracker (lab: textloc.score with weak = 6, minfeat = 1).
 */
import { cleanHeard } from "../locate/text";
import { features } from "../locate/text";
import type { LocateIndex } from "../locate/match";

export function scoreHeardWeak(index: LocateIndex, heard: string, weak = 6, minFeatures = 1): Map<string, number> {
  const out = new Map<string, number>();
  const q = features(cleanHeard(heard));
  if (q.size === 0) return out;
  let info = 0;
  const acc = new Float64Array(index.blockItem.length);
  for (const x of q) {
    const w = index.idf.get(x);
    if (w === undefined) {
      info += index.defaultIdf;
      continue;
    }
    info += w;
    for (const b of index.postings.get(x)!) acc[b]! += w;
  }
  if (q.size < minFeatures) return out;
  const k = weak > 0 ? Math.min(1, info / weak) : 1;
  acc.forEach((s, b) => {
    if (s <= 0) return;
    const id = index.blockItem[b]!;
    const v = (s / info) * k;
    if (v > (out.get(id) ?? 0)) out.set(id, v);
  });
  return out;
}
