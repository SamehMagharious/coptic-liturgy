/**
 * Word spotting with fuzzy matching (lab iteration 5, lab/wordspot/): the few words the acoustic model gets right in
 * a chanted Mass, aligned in order against today's liturgy words, pin the place where sound spotting alone cannot.
 *
 *  heard words (greedy CTC words of each 5 s block, normalized)
 *   → fuzzy match against the liturgy's word types (normalized Levenshtein ≥ 0.72, weighted by rarity)
 *   → Smith–Waterman of the last 60 s of heard words against the liturgy word sequence (order kept, gaps allowed)
 *   → best alignment ending in each segment, minus the same words in reversed order (an order-destroyed null)
 *   → minus a per-part chance level, margin, scale → added to the segment evidence (locator.ts).
 * Arabic model only (Arabic + Coptic written in Arabic letters + the season's Fractions). Pure TS, no DOM.
 */
import type { Layout } from "./layout";

// ---- normalization (lab ws.norm) -----------------------------------------------------------------------------------
const TASHKEEL = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g;

/** No tashkeel, folded alef / ya / ta marbuta / hamza seats, Arabic letters only. */
export function normWord(w: string): string {
  return w
    .replace(TASHKEEL, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[^ء-ي]/g, "");
}

/** Normalized words of a text (empty ones dropped). */
export function normWords(text: string): string[] {
  const out: string[] = [];
  for (const x of text.split(/\s+/)) {
    const n = normWord(x);
    if (n) out.push(n);
  }
  return out;
}

// ---- liturgy words -------------------------------------------------------------------------------------------------
export type WordField = "ar" | "cop";

interface TextBlockLike {
  type: string;
  ar?: string | null;
  copAr?: string | null;
}
export interface LiturgyLike {
  sections: { items: { id: string; blocks: TextBlockLike[] }[] }[];
}
export interface FractionLike {
  season: string;
  anyTime: boolean;
  ar?: string;
  copAr?: string;
}

/** Today-independent word text of every part: per text block its weight and its normalized words per field. */
export interface WordText {
  fields: WordField[];
  items: Record<string, { w: number[]; f: string[][][] }>;
  /** alternatives (seasonal Fractions), per part */
  alts: Record<string, { season: string; anyTime: boolean; f: string[][] }[]>;
}

export function buildWordText(lit: LiturgyLike, fractions: readonly FractionLike[], fields: WordField[] = ["ar", "cop"]): WordText {
  const items: WordText["items"] = {};
  for (const s of lit.sections)
    for (const it of s.items) {
      const blocks = it.blocks.filter((b) => b.type === "text");
      items[it.id] = {
        w: blocks.map((b) => Math.max(1, (b.ar || b.copAr || "").length)),
        f: blocks.map((b) => fields.map((f) => normWords((f === "cop" ? b.copAr : b.ar) || ""))),
      };
    }
  const alts: WordText["alts"] = {
    fraction: fractions.map((a) => ({
      season: a.season,
      anyTime: a.anyTime,
      f: fields.map((f) => normWords((f === "cop" ? a.copAr : a.ar) || "")),
    })),
  };
  return { fields, items, alts };
}

/** Liturgy words of today's layout: word types, the type and segment of every word, and rarity (idf) per type. */
export interface WordLexicon {
  types: string[];
  /** per liturgy word (in liturgy order): its type and its segment */
  wtype: Int32Array;
  wseg: Int32Array;
  idf: Float32Array;
}

export function buildWordLexicon(layout: Layout, wt: WordText, fractionSeasons: ReadonlySet<string>): WordLexicon {
  // segments of each part (lab: nb / off of the layout)
  const off = new Map<number, number>(), nb = new Map<number, number>();
  layout.segItem.forEach((p, s) => {
    if (!off.has(p)) off.set(p, s);
    nb.set(p, (nb.get(p) ?? 0) + 1);
  });
  const segOf = new Map<string, [number, number]>();
  {
    let s = 0;
    for (const k of layout.items) {
      const p = layout.segItem[s]!;
      segOf.set(k, [off.get(p)!, nb.get(p)!]);
      s += nb.get(p)!;
    }
  }
  const words: string[] = [];
  const wseg: number[] = [];
  const F = wt.fields.length;
  for (const k of layout.items) {
    const it = wt.items[k];
    const so = segOf.get(k);
    if (!it || !so) continue;
    const [o, n] = so;
    const W = it.w.reduce((a, x) => a + x, 0);
    let cum = 0;
    it.w.forEach((wb, bi) => {
      for (let fi = 0; fi < F; fi++) {
        const ws = it.f[bi]![fi]!;
        const m = ws.length;
        for (let i = 0; i < m; i++) {
          const fr = (cum + ((i + 0.5) / m) * wb) / W;
          words.push(ws[i]!);
          wseg.push(o + Math.min(n - 1, Math.floor(fr * n)));
        }
      }
      cum += wb;
    });
    const alts = (wt.alts[k] ?? []).filter((a) => a.anyTime || fractionSeasons.has(a.season));
    for (let fi = 0; fi < F; fi++)
      for (const a of alts) {
        const xs = a.f[fi]!;
        const m = xs.length;
        for (let i = 0; i < m; i++) {
          words.push(xs[i]!);
          wseg.push(o + Math.min(n - 1, Math.floor(((i + 0.5) / m) * n)));
        }
      }
  }
  const types = Array.from(new Set(words)).sort(cmpCodePoints);
  const tix = new Map(types.map((t, i) => [t, i]));
  const wtype = Int32Array.from(words, (w) => tix.get(w)!);
  const cnt = new Float64Array(types.length);
  for (const t of wtype) cnt[t]!++;
  const N = words.length;
  const idf = Float32Array.from(cnt, (c) => Math.log(N / c));
  return { types, wtype, wseg: Int32Array.from(wseg), idf };
}

/** Python's sorted() order for str (code points). */
function cmpCodePoints(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = a.codePointAt(i)! - b.codePointAt(i)!;
    if (d) return d;
  }
  return a.length - b.length;
}

// ---- fuzzy matching + alignment ------------------------------------------------------------------------------------
export interface WordSpotParams {
  /** similarity threshold (normalized Levenshtein) */
  th: number;
  /** words shorter than this must match exactly */
  minLen: number;
  /** skip a heard word (garbage) / skip a liturgy word (unheard) / per heard word after the last aligned one */
  gh: number;
  gl: number;
  ghTail: number;
}
export const WS_PARAMS: WordSpotParams = { th: 0.72, minLen: 3, gh: 1, gl: 0.15, ghTail: 0.5 };

const F32 = Math.fround;

/** Normalized Levenshtein similarity (rapidfuzz Levenshtein.normalized_similarity), with an early exit below `min`. */
export function levSim(a: string, b: string, row: Int32Array, min = 0): number {
  const la = a.length, lb = b.length, mx = Math.max(la, lb);
  if (!mx) return 1;
  if (1 - Math.abs(la - lb) / mx < min) return 0;
  for (let j = 0; j <= lb; j++) row[j] = j;
  for (let i = 1; i <= la; i++) {
    let prev = row[0]!;
    row[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cur = row[j]!;
      const sub = prev + (ca === b.charCodeAt(j - 1) ? 0 : 1);
      const del = cur + 1, ins = row[j - 1]! + 1;
      row[j] = sub < del ? (sub < ins ? sub : ins) : del < ins ? del : ins;
      prev = cur;
    }
  }
  return 1 - row[lb]! / mx;
}

export class WordSpotter {
  private readonly cache = new Map<string, Float32Array | null>();
  private readonly lev = new Int32Array(256);
  private readonly typeIndex: Map<string, number>;
  private prev: Float32Array;
  private cur: Float32Array;
  private best: Float32Array;

  constructor(readonly lex: WordLexicon, readonly p: WordSpotParams = WS_PARAMS) {
    this.typeIndex = new Map(lex.types.map((t, i) => [t, i]));
    const N = lex.wtype.length;
    this.prev = new Float32Array(N + 1);
    this.cur = new Float32Array(N + 1);
    this.best = new Float32Array(N);
  }

  /** Match score of one heard word against every type (idf-weighted; null when nothing matches). */
  row(w: string): Float32Array | null {
    const hit = this.cache.get(w);
    if (hit !== undefined) return hit;
    const { types, idf } = this.lex;
    const th = F32(this.p.th);
    const v = new Float32Array(types.length);
    let any = false;
    if (w.length < this.p.minLen) {
      const i = this.typeIndex.get(w);
      if (i !== undefined) {
        v[i] = F32(1 * idf[i]!);
        any = true;
      }
    } else {
      for (let i = 0; i < types.length; i++) {
        const t = types[i]!;
        if (t.length >= this.lev.length) continue;
        const s = F32(levSim(w, t, this.lev, this.p.th - 1e-6));
        if (s >= th) {
          v[i] = F32(F32(F32(F32(s - th) / F32(1 - this.p.th)) * 0.5 + 0.5) * idf[i]!);
          any = true;
        }
      }
    }
    const out = any ? v : null;
    if (this.cache.size > 20000) this.cache.clear();
    this.cache.set(w, out);
    return out;
  }

  /** Does a heard word match any liturgy word? (and the best-matching type, for diagnostics) */
  bestType(w: string): string | null {
    const r = this.row(w);
    if (!r) return null;
    let b = -1, bv = 0;
    for (let i = 0; i < r.length; i++) if (r[i]! > bv) (bv = r[i]!), (b = i);
    return b >= 0 ? this.lex.types[b]! : null;
  }

  /** Best local-alignment score ending at each liturgy word (lab swalign.c). */
  private align(heard: readonly string[], reversed: boolean): Float32Array {
    const { wtype } = this.lex;
    const N = wtype.length;
    const { gh, gl, ghTail } = this.p;
    let prev = this.prev, cur = this.cur;
    const best = this.best;
    prev.fill(0);
    cur.fill(0);
    best.fill(0);
    const M = heard.length;
    for (let ii = 0; ii < M; ii++) {
      const r = this.row(heard[reversed ? M - 1 - ii : ii]!);
      cur[0] = 0;
      for (let j = 1; j <= N; j++) {
        const sc = r ? r[wtype[j - 1]!]! : 0;
        let v = prev[j - 1]! + (sc > 0 ? sc : -1);
        const a = prev[j]! - gh;
        if (a > v) v = a;
        const b = cur[j - 1]! - gl;
        if (b > v) v = b;
        cur[j] = v < 0 ? 0 : v;
      }
      for (let j = 0; j < N; j++) {
        const d = best[j]! - ghTail, c = cur[j + 1]!;
        best[j] = d > c ? d : c;
      }
      const t = prev;
      prev = cur;
      cur = t;
    }
    this.prev = prev;
    this.cur = cur;
    return best;
  }

  /** Per segment: best alignment ending there minus the reversed-order alignment (rev = its weight). */
  segScores(heard: readonly string[], nseg: number, rev = 1): Float32Array | null {
    if (!heard.length) return null;
    const { wseg } = this.lex;
    const seg = new Float32Array(nseg);
    const e = this.align(heard, false);
    for (let j = 0; j < e.length; j++) if (e[j]! > seg[wseg[j]!]!) seg[wseg[j]!] = e[j]!;
    if (rev > 0 && heard.length > 1) {
      const sr = new Float32Array(nseg);
      const er = this.align(heard, true);
      for (let j = 0; j < er.length; j++) if (er[j]! > sr[wseg[j]!]!) sr[wseg[j]!] = er[j]!;
      for (let s = 0; s < nseg; s++) {
        const v = F32(seg[s]! - F32(rev * sr[s]!));
        seg[s] = v > 0 ? v : 0;
      }
    }
    return seg;
  }
}
