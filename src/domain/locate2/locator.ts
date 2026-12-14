/**
 * Locator2 — the v2 "Find my place" engine (lab design P4, docs/LOCATE2.md):
 * CTC spotting of the last window of acoustic-model posteriors against today's token text, per segment,
 * fused with weak text evidence from the model's own greedy words, into a forward-only position tracker with an
 * off-script state (find mode only). Pure TypeScript, deterministic, no DOM.
 */
import type { LocateIndex } from "../locate/match";
import type { ModelId, TokenText } from "./data";
import { buildLayout, scoresPerSegment, type Layout } from "./layout";
import { spot } from "./spot";
import { scoreHeardWeak } from "./text";
import { PosTracker, type TrackerOptions } from "./tracker";
import { buildWordLexicon, normWord, WordSpotter, type WordText } from "./words";

export interface Locator2Params {
  /** spotting bonus per matched token */
  delta: number;
  /** evidence = max(0, raw − median − margin·f) / (K·f), f = window / 20 s */
  K: number;
  margin: number;
  /** text evidence weight and "weak evidence" saturation (summed IDF) */
  wText: number;
  weak: number;
  /** seconds between updates (the tracker's dt) */
  tick: number;
  beta: number;
  /** segment length (s) */
  seg: number;
  /** off-script state quantile in find mode */
  nullQ: number;
  /** start hint window, in parts relative to the tapped part */
  hint: [number, number];
  /** shown as "probably" / "confirmed" when this much mass sits on a part and its neighbours */
  tentative: number;
  confident: number;
  /** subtract per-part chance-level offsets (lab "debias"); off in P4 */
  useOffsets: boolean;
  /** word spotting (lab iteration 5): evidence += wWS · max(0, align − offset − wsMargin) / wsK; needs `words` */
  useWS: boolean;
  wWS: number;
  wsK: number;
  wsMargin: number;
  /** weight of the reversed-order null */
  wsRev: number;
}

/** Lab iteration-4 settings (P4), tuned on the first three Masses only. */
export const PARAMS: Record<ModelId, Locator2Params> = {
  "fc-ar": {
    delta: 6, K: 100, margin: 20, wText: 0.5, weak: 6, tick: 5, beta: 12, seg: 10, nullQ: 0.99,
    hint: [-2, 20], tentative: 0.3, confident: 0.7, useOffsets: false,
    useWS: true, wWS: 1, wsK: 20, wsMargin: 5, wsRev: 1,
  },
  "en-small": {
    delta: 4, K: 40, margin: 0, wText: 0.5, weak: 6, tick: 5, beta: 12, seg: 10, nullQ: 0.99,
    hint: [-2, 20], tentative: 0.3, confident: 0.7, useOffsets: false,
    useWS: false, wWS: 1, wsK: 20, wsMargin: 5, wsRev: 1,
  },
};

export interface Locator2Options {
  model: ModelId;
  /** every part id in liturgy order (positions) */
  order: readonly string[];
  /** today's parts, in liturgy order */
  activeItemIds: readonly string[];
  tokens: TokenText;
  /** expected seconds per part (Arabic- or English-paced, matching the Mass language) */
  durations: Record<string, number>;
  /** seasons whose own Fractions apply today (seasons.ts) */
  fractionSeasons: ReadonlySet<string>;
  /** v1 matcher index, for text evidence; omit to use sound only */
  textIndex?: LocateIndex;
  offsets?: Record<string, number>;
  /** liturgy word text for word spotting (buildWordText) and its per-part chance levels (ws-offsets.json) */
  words?: WordText;
  wsOffsets?: Record<string, number>;
  params?: Partial<Locator2Params>;
}

/** What word spotting saw in the last update (for diagnostics). */
export interface WordStats {
  heard: number;
  matched: number;
  /** liturgy words matched by the most recent heard words (newest last) */
  recent: string[];
}

export interface Candidate {
  itemId: string;
  /** mass on the part and its two neighbours */
  conf: number;
}

export type LocateState =
  | { kind: "listening"; top: Candidate[] }
  | { kind: "off-script"; top: Candidate[] }
  | { kind: "probable"; itemId: string; conf: number; top: Candidate[] }
  | { kind: "confirmed"; itemId: string; conf: number; top: Candidate[] };

export class Locator2 {
  readonly params: Locator2Params;
  readonly layout: Layout;
  private readonly pos: Map<string, number>;
  private readonly segOffset: Float32Array | null;
  private tr!: PosTracker;
  private cands: Candidate[] = [];
  private readonly perTok: Float32Array;
  private readonly ws: WordSpotter | null;
  private readonly wsOff: Float32Array | null;
  private wstats: WordStats = { heard: 0, matched: 0, recent: [] };

  constructor(private readonly opts: Locator2Options) {
    this.params = { ...PARAMS[opts.model], ...opts.params };
    this.pos = new Map(opts.order.map((k, i) => [k, i]));
    this.layout = buildLayout({
      text: opts.tokens,
      pos: this.pos,
      active: opts.activeItemIds,
      durations: opts.durations,
      fractionSeasons: opts.fractionSeasons,
      seg: this.params.seg,
    });
    this.perTok = new Float32Array(this.layout.toks.length);
    if (this.params.useOffsets && opts.offsets) {
      const so = new Float32Array(this.layout.segItem.length);
      this.layout.segItem.forEach((p, s) => (so[s] = opts.offsets![opts.order[p]!] ?? 0));
      this.segOffset = so;
    } else this.segOffset = null;
    if (this.params.useWS && opts.words) {
      this.ws = new WordSpotter(buildWordLexicon(this.layout, opts.words, opts.fractionSeasons));
      const wo = new Float32Array(this.layout.segItem.length);
      if (opts.wsOffsets) this.layout.segItem.forEach((p, s) => (wo[s] = opts.wsOffsets![opts.order[p]!] ?? 0));
      this.wsOff = wo;
    } else {
      this.ws = null;
      this.wsOff = null;
    }
    this.reset();
  }

  /** Start over. With a tapped part (or the part being followed) the search starts near it and the off-script
   *  state is off; without one, anywhere in today's liturgy. */
  reset(startHint?: string): void {
    const p = this.params;
    const hinted = startHint !== undefined && this.pos.has(startHint);
    const opts: TrackerOptions = { dt: p.tick, beta: p.beta, nullQ: hinted ? undefined : p.nullQ };
    this.tr = new PosTracker(this.layout, opts);
    if (hinted) {
      const i = this.pos.get(startHint!)!;
      this.tr.startItems(i + p.hint[0], i + p.hint[1]);
    }
    this.cands = [];
  }

  /** Raw spotting score per segment for a window of posteriors [T × V] (blank = column 0). */
  spotSegments(lp: Float32Array, T: number, V: number): Float32Array {
    spot(lp, T, V, this.layout.toks, this.params.delta, this.perTok);
    return scoresPerSegment(this.layout, this.perTok);
  }

  /**
   * One update (every `tick` seconds) from the posteriors of the last window, the words heard in the last ~20 s
   * (text evidence) and, for word spotting, the words heard in the last 60 s, oldest first.
   */
  update(lp: Float32Array, T: number, V: number, fps: number, text?: string, heardWords?: readonly string[]): LocateState {
    const windowSec = T / fps;
    return this.ingest(windowSec >= 5 ? this.spotSegments(lp, T, V) : null, windowSec, text, heardWords);
  }

  /** Same as update() with precomputed per-segment spotting scores (raw = null: no acoustic evidence). */
  ingest(raw: Float32Array | null, windowSec: number, text?: string, heardWords?: readonly string[]): LocateState {
    const p = this.params;
    const S = this.layout.segItem.length;
    let ev: Float64Array | null = null;
    if (raw && windowSec >= 5) {
      const f = Math.min(1, windowSec / 20);
      const r = Float64Array.from(raw);
      const valid: number[] = [];
      for (let s = 0; s < S; s++) {
        if (r[s]! > -1e8) {
          if (this.segOffset) r[s] = r[s]! - this.segOffset[s]! * f;
          valid.push(r[s]!);
        }
      }
      if (valid.length) {
        const med = median(valid);
        ev = new Float64Array(S);
        for (let s = 0; s < S; s++) {
          if (raw[s]! > -1e8) ev[s] = Math.max(0, r[s]! - med - p.margin * f) / (p.K * f);
        }
      }
    }
    if (text && this.opts.textIndex) {
      const ts = scoreHeardWeak(this.opts.textIndex, text, p.weak, 1);
      if (ts.size) {
        const tv = new Float64Array(this.opts.order.length);
        for (const [id, v] of ts) {
          const i = this.pos.get(id);
          if (i !== undefined) tv[i] = v;
        }
        ev ??= new Float64Array(S);
        for (let s = 0; s < S; s++) ev[s]! += p.wText * tv[this.layout.segItem[s]!]!;
      }
    }
    if (this.ws && heardWords) {
      const heard: string[] = [];
      for (const w of heardWords) {
        const n = normWord(w);
        if (n) heard.push(n);
      }
      const seg = this.ws.segScores(heard, S, p.wsRev);
      let mx = 0;
      if (seg) for (let s = 0; s < S; s++) if (seg[s]! > mx) mx = seg[s]!;
      if (seg && mx > 0) {
        ev ??= new Float64Array(S);
        for (let s = 0; s < S; s++) {
          const e = Math.max(0, seg[s]! - this.wsOff![s]! - p.wsMargin) / p.wsK;
          ev[s]! += p.wWS * e;
        }
      }
      const recent: string[] = [];
      let matched = 0;
      for (const w of heard) {
        const b = this.ws.bestType(w);
        if (b) {
          matched++;
          recent.push(b);
        }
      }
      this.wstats = { heard: heard.length, matched, recent: recent.slice(-6) };
    }
    if (ev) for (let s = 0; s < S; s++) ev[s]! *= p.tick / 20;
    this.tr.step(ev);
    const m = this.tr.itemMass(this.opts.order.length);
    const idx = Array.from(m.keys()).sort((x, y) => m[y]! - m[x]! || x - y).slice(0, 3);
    this.cands = idx.map((j) => ({
      itemId: this.opts.order[j]!,
      conf: (j > 0 ? m[j - 1]! : 0) + m[j]! + (j + 1 < m.length ? m[j + 1]! : 0),
    }));
    return this.state();
  }

  /** Word spotting in the last update (null when off). */
  get wordStats(): WordStats | null {
    return this.ws ? this.wstats : null;
  }

  get candidates(): Candidate[] {
    return this.cands;
  }

  /** Share of belief on "the audio is not in the app's text" (find mode only). */
  get offScript(): number {
    return this.tr.n;
  }

  state(): LocateState {
    const top = this.cands;
    const c = top[0];
    if (c && c.conf >= this.params.confident) return { kind: "confirmed", itemId: c.itemId, conf: c.conf, top };
    if (c && c.conf >= this.params.tentative) return { kind: "probable", itemId: c.itemId, conf: c.conf, top };
    if (this.tr.nullOn && this.tr.n >= OFF_SCRIPT) return { kind: "off-script", top };
    return { kind: "listening", top };
  }
}

/** Shown as "off-script" (not in the app's text) above this share; the find-mode prior is 0.5. */
const OFF_SCRIPT = 0.6;

export function median(xs: number[]): number {
  const s = Float64Array.from(xs).sort();
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
}
