/**
 * Segment layout of today's liturgy (port of the lab's pos/seg.py).
 * Each part is cut into nb ≈ (expected duration / 10 s) segments; every token of every text version of a block is
 * placed at its fractional position inside its part (block-weighted), so the Arabic and Coptic versions of the same
 * block land on the same segments. Alternatives (seasonal Fractions) are spread over their whole part; extra English
 * locate lines go to the part's first segment.
 */
import { decodeTokens, type TokenText } from "./data";

export interface Layout {
  /** today's parts, in liturgy order */
  items: string[];
  /** per segment: position of its part in the full liturgy order */
  segItem: Int32Array;
  /** per segment: expected seconds (float32, as in the lab) */
  segDur: Float32Array;
  segFirst: Uint8Array;
  /** concatenated token text and the segment of each token */
  toks: Uint16Array;
  tseg: Int32Array;
}

/** Python's round(): halves go to the even neighbour. */
export function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

export interface LayoutInput {
  text: TokenText;
  /** position of every part in the full liturgy order */
  pos: ReadonlyMap<string, number>;
  /** today's parts, in liturgy order */
  active: readonly string[];
  /** expected seconds per part */
  durations: Record<string, number>;
  /** seasons whose own Fractions apply today (the "any time" ones always do) */
  fractionSeasons: ReadonlySet<string>;
  seg?: number;
}

export function buildLayout(inp: LayoutInput): Layout {
  const seg = inp.seg ?? 10;
  const items = inp.active.filter((k) => inp.text.items[k] && inp.pos.has(k));
  const nb = new Map<string, number>();
  const off = new Map<string, number>();
  let o = 0;
  for (const k of items) {
    const d = inp.durations[k] ?? 10;
    const n = Math.max(1, roundHalfEven(d / seg));
    nb.set(k, n);
    off.set(k, o);
    o += n;
  }
  const S = o;
  const segItem = new Int32Array(S);
  const segDur = new Float32Array(S);
  const segFirst = new Uint8Array(S);
  for (const k of items) {
    const n = nb.get(k)!;
    const b = off.get(k)!;
    const d = inp.durations[k] ?? 10;
    for (let j = 0; j < n; j++) {
      segItem[b + j] = inp.pos.get(k)!;
      segDur[b + j] = d / n;
      segFirst[b + j] = j === 0 ? 1 : 0;
    }
  }
  const toks: number[] = [];
  const tseg: number[] = [];
  const fields = inp.text.fields;
  for (const k of items) {
    const it = inp.text.items[k]!;
    const n = nb.get(k)!;
    const b0 = off.get(k)!;
    const W = it.w.reduce((a, x) => a + x, 0);
    let cum = 0;
    it.w.forEach((wb, bi) => {
      for (let fi = 0; fi < fields.length; fi++) {
        const t = decodeTokens(it.t[bi]?.[fi] ?? "");
        const m = t.length;
        for (let i = 0; i < m; i++) {
          const fr = (cum + ((i + 0.5) / m) * wb) / W;
          toks.push(t[i]!);
          tseg.push(b0 + Math.min(n - 1, Math.floor(fr * n)));
        }
      }
      cum += wb;
    });
    const alts = (inp.text.alts[k] ?? []).filter((a) => a.anyTime || inp.fractionSeasons.has(a.season));
    for (let fi = 0; fi < fields.length; fi++) {
      for (const a of alts) {
        const t = decodeTokens(a.t[fi] ?? "");
        const m = t.length;
        for (let i = 0; i < m; i++) {
          toks.push(t[i]!);
          tseg.push(b0 + Math.min(n - 1, Math.floor(((i + 0.5) / m) * n)));
        }
      }
    }
    if (fields.includes("en")) {
      for (const line of it.x ?? []) {
        for (const x of decodeTokens(line)) {
          toks.push(x);
          tseg.push(b0);
        }
      }
    }
  }
  return {
    items,
    segItem,
    segDur,
    segFirst,
    toks: Uint16Array.from(toks),
    tseg: Int32Array.from(tseg),
  };
}

/** Best spotting score per segment (−1e9 where no token scored). */
export function scoresPerSegment(layout: Layout, perToken: Float32Array): Float32Array {
  const r = new Float32Array(layout.segItem.length).fill(-1e9);
  const ts = layout.tseg;
  for (let i = 0; i < ts.length; i++) {
    const s = ts[i]!;
    if (perToken[i]! > r[s]!) r[s] = perToken[i]!;
  }
  return r;
}
