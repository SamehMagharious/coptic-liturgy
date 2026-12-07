/**
 * Score heard text against every part of a liturgy (port of matcher2.Matcher2.score_all).
 * Each text block's Arabic, Coptic-Arabic and English, plus each extra English line, is a
 * "block"; a part scores as its best block. Block score = IDF-weighted share of the heard
 * features that the block contains.
 */
import type { Liturgy } from "../content/schema";
import { cleanHeard, features } from "./text";

export interface LocateIndex {
  /** item id of each block */
  readonly blockItem: string[];
  /** feature -> block indices containing it */
  readonly postings: Map<string, number[]>;
  readonly idf: Map<string, number>;
  readonly defaultIdf: number;
}

const MIN_FEATURES = 4;

export function buildLocateIndex(liturgy: Liturgy, extraEn: Record<string, string[]> = {}): LocateIndex {
  const blockItem: string[] = [];
  const blockFeats: Set<string>[] = [];
  const add = (itemId: string, text: string | undefined) => {
    if (!text) return;
    blockItem.push(itemId);
    blockFeats.push(features(text));
  };
  for (const section of liturgy.sections) {
    for (const item of section.items) {
      for (const b of item.blocks) {
        if (b.type !== "text") continue;
        add(item.id, b.ar);
        add(item.id, b.copAr);
        add(item.id, b.en);
      }
      for (const line of extraEn[item.id] ?? []) add(item.id, line);
    }
  }
  const postings = new Map<string, number[]>();
  blockFeats.forEach((f, i) => {
    for (const x of f) {
      let p = postings.get(x);
      if (!p) postings.set(x, (p = []));
      p.push(i);
    }
  });
  const n = blockItem.length;
  const idf = new Map<string, number>();
  for (const [x, p] of postings) idf.set(x, Math.log(1 + n / p.length));
  return { blockItem, postings, idf, defaultIdf: Math.log(1 + n) };
}

/** item id -> score in [0, 1]; empty map when too little usable text was heard. */
export function scoreHeard(index: LocateIndex, heard: string): Map<string, number> {
  const q = features(cleanHeard(heard));
  const out = new Map<string, number>();
  if (q.size < MIN_FEATURES) return out;
  let qw = 0;
  const acc = new Float64Array(index.blockItem.length);
  for (const x of q) {
    const w = index.idf.get(x);
    if (w === undefined) {
      qw += index.defaultIdf;
      continue;
    }
    qw += w;
    for (const b of index.postings.get(x)!) acc[b]! += w;
  }
  acc.forEach((s, b) => {
    if (s <= 0) return;
    const id = index.blockItem[b]!;
    const v = s / qw;
    if (v > (out.get(id) ?? 0)) out.set(id, v);
  });
  return out;
}
