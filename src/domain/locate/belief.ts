/**
 * Belief over where the liturgy is (port of tools/audio-locate/hmm.py).
 *
 * Keeps a probability for every part instead of one guess. Each 20-second tick the belief
 * drifts forward (stay, or advance a few parts; rarely one back), then is re-weighted by how
 * well each part matches what was heard (likelihood exp(beta * score)). With no usable text
 * (silence, long chanted vowels) it only drifts. Because it never commits, a wrong turn can
 * be undone by later evidence.
 */
export interface BeliefOptions {
  pStay?: number;
  decay?: number;
  kMax?: number;
  pBack?: number;
  beta?: number;
}

const FLOOR = 1e-6;

export class Belief {
  private readonly ids: string[];
  private readonly pos: Map<string, number>;
  private readonly moves: [number, number][];
  private readonly beta: number;
  private b: Float64Array;

  constructor(itemIds: string[], opts: BeliefOptions = {}) {
    const { pStay = 0.6, decay = 0.6, kMax = 6, pBack = 0.02, beta = 12 } = opts;
    if (itemIds.length === 0) throw new Error("Belief needs at least one part");
    this.ids = itemIds;
    this.pos = new Map(itemIds.map((id, i) => [id, i]));
    this.beta = beta;
    const fwd = Array.from({ length: kMax }, (_, k) => decay ** k);
    const z = fwd.reduce((a, b) => a + b, 0);
    this.moves = [
      [0, pStay],
      [-1, pBack],
      ...fwd.map((w, k): [number, number] => [k + 1, ((1 - pStay - pBack) * w) / z]),
    ];
    this.b = new Float64Array(itemIds.length).fill(1 / itemIds.length);
  }

  get size() {
    return this.ids.length;
  }

  has(itemId: string) {
    return this.pos.has(itemId);
  }

  startUniform() {
    this.b = new Float64Array(this.ids.length).fill(1 / this.ids.length);
  }

  /** Uniform over state indices [lo, hi] (clipped), tiny floor elsewhere. */
  private startBetween(lo: number, hi: number) {
    const n = this.ids.length;
    this.b = new Float64Array(n).fill(FLOOR);
    for (let j = Math.max(0, lo); j <= Math.min(n - 1, hi); j++) this.b[j] = 1;
    this.normalize();
  }

  startAt(itemId: string, spread = 0) {
    const i = this.indexOf(itemId);
    this.startBetween(i - spread, i + spread);
  }

  startAround(itemId: string, behind: number, ahead: number) {
    const i = this.indexOf(itemId);
    this.startBetween(i - behind, i + ahead);
  }

  /** One 20-second tick. */
  step(scores: Map<string, number> | null) {
    const n = this.ids.length;
    const nb = new Float64Array(n).fill(FLOOR);
    for (let i = 0; i < n; i++) {
      const p = this.b[i]!;
      if (p < 1e-9) continue;
      for (const [d, w] of this.moves) {
        const j = i + d;
        if (j >= 0 && j < n) nb[j]! += p * w;
      }
    }
    if (scores && scores.size > 0) {
      for (const [id, s] of scores) {
        const j = this.pos.get(id);
        if (j !== undefined) nb[j]! *= Math.exp(this.beta * s);
      }
    }
    this.b = nb;
    this.normalize();
  }

  best(): { itemId: string; p: number } {
    let bi = 0;
    for (let i = 1; i < this.b.length; i++) if (this.b[i]! > this.b[bi]!) bi = i;
    return { itemId: this.ids[bi]!, p: this.b[bi]! };
  }

  /** Probability mass on the part and its neighbours (±k). */
  confidence(itemId: string, k = 1): number {
    const i = this.indexOf(itemId);
    let s = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(this.b.length - 1, i + k); j++) s += this.b[j]!;
    return s;
  }

  /** Distinct parts by probability, best first. */
  top(n: number): { itemId: string; p: number }[] {
    return Array.from(this.b, (p, i) => ({ itemId: this.ids[i]!, p }))
      .sort((a, b) => b.p - a.p)
      .slice(0, n);
  }

  private indexOf(itemId: string): number {
    const i = this.pos.get(itemId);
    if (i === undefined) throw new Error(`unknown part ${itemId}`);
    return i;
  }

  private normalize() {
    let z = 0;
    for (const x of this.b) z += x;
    for (let i = 0; i < this.b.length; i++) this.b[i]! /= z;
  }
}
