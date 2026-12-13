/**
 * Position tracker (port of the lab's pos/tracker.py): a forward filter over the segments of today's liturgy,
 * each with a "paused" twin (sermon, silence), plus an optional single "off-script" state for audio that is not in
 * the app's text (an unknown hymn, music). Segments have expected dwell times, so a part of nb segments lasts about
 * its expected duration; progress is forward-only except a small step back, and the next part may be skipped.
 */
import type { Layout } from "./layout";

export interface TrackerOptions {
  dt?: number;
  beta?: number;
  pBack?: number;
  fast?: number;
  skip?: number;
  pPause?: number;
  pResume?: number;
  floor?: number;
  /** off-script state: its evidence each update is this quantile of the segment evidence (e.g. 0.99); off when undefined */
  nullQ?: number;
  nullIn?: number;
  nullOut?: number;
  nullScale?: number;
}

/** Linear-interpolated quantile, as numpy's default. */
export function quantile(xs: Float64Array, q: number): number {
  const s = Float64Array.from(xs).sort();
  const pos = q * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(s.length - 1, lo + 1);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

export class PosTracker {
  readonly S: number;
  a: Float64Array;
  p: Float64Array;
  n = 0;
  private readonly stay: Float64Array;
  private readonly fwdW: number[];
  private readonly skips: [number, number[]][];
  private readonly o: Required<Omit<TrackerOptions, "nullQ">> & { nullQ?: number };

  constructor(
    private readonly layout: Layout,
    opts: TrackerOptions = {},
  ) {
    const dt = opts.dt ?? 5;
    this.o = {
      dt,
      beta: opts.beta ?? 12,
      pBack: opts.pBack ?? 0.01,
      fast: opts.fast ?? 0.15,
      skip: opts.skip ?? 0.02,
      pPause: opts.pPause ?? dt / 900,
      pResume: opts.pResume ?? dt / 150,
      floor: opts.floor ?? 1e-9,
      nullQ: opts.nullQ,
      nullIn: opts.nullIn ?? dt / 1200,
      nullOut: opts.nullOut ?? dt / 60,
      nullScale: opts.nullScale ?? 1,
    };
    const S = layout.segItem.length;
    this.S = S;
    this.stay = new Float64Array(S);
    for (let s = 0; s < S; s++) this.stay[s] = Math.exp(-dt / Math.max(layout.segDur[s]!, 2));
    const f = this.o.fast;
    const w = [1, f, f * f, f * f * f];
    const z = w.reduce((a, x) => a + x, 0);
    this.fwdW = w.map((x) => x / z);
    // skip targets from a part's last segment: first segment of the part after next, and the one after that
    const it = layout.segItem;
    const firsts: number[] = [];
    for (let s = 0; s < S; s++) if (layout.segFirst[s]) firsts.push(s);
    this.skips = [];
    for (let s = 0; s < S; s++) {
      const last = s === S - 1 || it[s + 1] !== it[s];
      if (!last) continue;
      let k = 0; // searchsorted(firsts, s + 1)
      while (k < firsts.length && firsts[k]! < s + 1) k++;
      const tg = [k + 1, k + 2].filter((j) => j < firsts.length).map((j) => firsts[j]!);
      this.skips.push([s, tg]);
    }
    this.a = new Float64Array(S);
    this.p = new Float64Array(S);
    this.uniform();
  }

  get nullOn(): boolean {
    return this.o.nullQ !== undefined;
  }

  uniform(): void {
    this.a.fill(1 / this.S);
    this.p.fill(0);
    this.n = 0;
    if (this.nullOn) {
      this.n = 0.5;
      for (let s = 0; s < this.S; s++) this.a[s]! *= 0.5;
    }
  }

  /** Concentrate belief on parts whose liturgy position is in [lo, hi] (a start hint); off-script mass cleared. */
  startItems(lo: number, hi: number, weightOut = 1e-4): void {
    const it = this.layout.segItem;
    let z = 0;
    for (let s = 0; s < this.S; s++) {
      const v = it[s]! >= lo && it[s]! <= hi ? 1 : weightOut;
      this.a[s] = v;
      z += v;
    }
    for (let s = 0; s < this.S; s++) this.a[s]! /= z;
    this.p.fill(0);
    this.n = 0;
  }

  /** One update of dt seconds; `ev` = per-segment evidence (already scaled), or null for none. */
  step(ev: Float64Array | null): void {
    const { a, p, stay, S } = this;
    const o = this.o;
    const move = new Float64Array(S);
    const na = new Float64Array(S);
    for (let s = 0; s < S; s++) {
      move[s] = a[s]! * (1 - stay[s]!);
      na[s] = a[s]! * stay[s]!;
    }
    for (let d = 1; d <= 4; d++) {
      const wd = this.fwdW[d - 1]!;
      for (let s = d; s < S; s++) na[s]! += move[s - d]! * (1 - o.pBack) * wd;
    }
    for (let s = 0; s < S - 1; s++) na[s]! += a[s + 1]! * o.pBack;
    const sk = new Float64Array(S);
    for (const [s, tg] of this.skips) {
      if (!tg.length) continue;
      const m = move[s]! * o.skip;
      for (const t of tg) sk[t]! += m / tg.length;
    }
    const np = new Float64Array(S);
    for (let s = 0; s < S; s++) {
      na[s]! += sk[s]!;
      np[s] = p[s]! * (1 - o.pResume) + a[s]! * o.pPause;
      na[s] = na[s]! * (1 - o.pPause) + p[s]! * o.pResume;
    }
    let nn = this.n;
    if (this.nullOn) {
      let totA = 0;
      for (let s = 0; s < S; s++) totA += na[s]!;
      nn = this.n * (1 - o.nullOut) + totA * o.nullIn;
      for (let s = 0; s < S; s++) na[s] = na[s]! * (1 - o.nullIn) + (this.n * o.nullOut) / S;
    }
    if (ev) {
      for (let s = 0; s < S; s++) na[s]! *= Math.exp(Math.min(50, o.beta * ev[s]!));
      if (this.nullOn) nn *= Math.exp(Math.min(50, o.beta * o.nullScale * quantile(ev, o.nullQ!)));
    }
    let z = nn;
    for (let s = 0; s < S; s++) z += na[s]! + np[s]!;
    for (let s = 0; s < S; s++) {
      a[s] = Math.max(na[s]! / z, o.floor);
      p[s] = np[s]! / z;
    }
    this.n = nn / z;
  }

  /** Mass per liturgy position (active and paused), length nItems. */
  itemMass(nItems: number): Float64Array {
    const m = new Float64Array(nItems);
    const it = this.layout.segItem;
    for (let s = 0; s < this.S; s++) m[it[s]!]! += this.a[s]! + this.p[s]!;
    return m;
  }
}
