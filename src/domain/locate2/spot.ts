/**
 * CTC "spotting": the best local alignment of a window of acoustic-model posteriors against a long token sequence.
 * Port of the lab's spot.c (tools/audio-locate/acoustic/spot.c), kept bit-for-bit in float32 arithmetic.
 *
 *   em  : T x V natural-log posteriors, row-major, blank = column 0
 *   tok : S tokens (1..V-1), the whole of today's text in liturgy order
 *   out : per token, the best score of a path ending on that token (its letter state or the blank after it)
 *
 * Frame cost of a state = logp(label) − max_k logp(k) (≤ 0: how much worse than free decoding). A bonus `delta` is
 * earned each time a path ENTERS a token, and a path may start fresh (score 0) at any token and frame, so long
 * matching stretches win over short accidental ones.
 */
const NEG = -3.4028234663852886e38; // -FLT_MAX

export function spot(
  em: Float32Array,
  T: number,
  V: number,
  tok: ArrayLike<number>,
  delta: number,
  out: Float32Array,
): void {
  const S = tok.length;
  const J = 2 * S + 1;
  let prev = new Float32Array(J).fill(NEG);
  let cur = new Float32Array(J);
  const best = new Float32Array(J).fill(NEG);
  const fdelta = Math.fround(delta);
  for (let t = 0; t < T; t++) {
    const base = t * V;
    let mx = em[base]!;
    for (let v = 1; v < V; v++) {
      const x = em[base + v]!;
      if (x > mx) mx = x;
    }
    const eb = Math.fround(em[base]! - mx);
    // j = 0: leading blank
    {
      let m = 0;
      if (prev[0]! > m) m = prev[0]!;
      const v = Math.fround(m + eb);
      cur[0] = v;
      if (v > best[0]!) best[0] = v;
    }
    for (let k = 0; k < S; k++) {
      const j = 2 * k + 1;
      // letter state of token k
      let enter = 0;
      if (prev[j - 1]! > enter) enter = prev[j - 1]!;
      if (j >= 3 && tok[k] !== tok[k - 1] && prev[j - 2]! > enter) enter = prev[j - 2]!;
      enter = Math.fround(enter + fdelta);
      let v = prev[j]! > enter ? prev[j]! : enter;
      v = Math.fround(v + Math.fround(em[base + tok[k]!]! - mx));
      cur[j] = v;
      if (v > best[j]!) best[j] = v;
      // blank after token k
      const jb = j + 1;
      let m = 0;
      if (prev[jb]! > m) m = prev[jb]!;
      if (prev[jb - 1]! > m) m = prev[jb - 1]!;
      const vb = Math.fround(m + eb);
      cur[jb] = vb;
      if (vb > best[jb]!) best[jb] = vb;
    }
    const tmp = prev;
    prev = cur;
    cur = tmp;
  }
  for (let k = 0; k < S; k++) {
    const a = best[2 * k + 1]!;
    const b = best[2 * k + 2]!;
    out[k] = a > b ? a : b;
  }
}
