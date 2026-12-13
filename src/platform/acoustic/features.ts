/**
 * NeMo-style log-mel features, ported exactly from the lab's numpy code (lab/acoustic/fc.py `features`):
 * pre-emphasis 0.97 → zero "center" padding of n_fft/2 → frames of 512 every 160 samples with a 400-point
 * window centred in the 512 frame → power spectrum (257 bins) → 80 mel → log(x + 2^-24) →
 * per-feature normalisation over the chunk ((x − mean) / (std + 1e-5), population std).
 * Output is feature-major [80 × n] (row-major), i.e. the model's `audio_signal[0]`.
 * Pure TypeScript, no DOM — shared by the worker and the tests.
 */
export interface FeatureTables {
  /** mel filterbank, 80 rows × 257 columns */
  fb: number[][];
  /** analysis window, 400 points */
  window: number[];
}

export const N_FFT = 512;
export const HOP = 160;
const PREEMPH = 0.97;
const LOG_GUARD = 2 ** -24;
const STD_EPS = 1e-5;

export interface Features {
  data: Float32Array; // [nMels × frames]
  nMels: number;
  frames: number;
}

export class FeatureExtractor {
  private readonly win: Float64Array; // 512, window centred
  private readonly fb: Float64Array; // nMels × 257
  readonly nMels: number;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly rev: Uint16Array;

  constructor(t: FeatureTables) {
    this.nMels = t.fb.length;
    const bins = N_FFT / 2 + 1;
    this.fb = new Float64Array(this.nMels * bins);
    t.fb.forEach((row, m) => row.forEach((v, k) => (this.fb[m * bins + k] = v)));
    this.win = new Float64Array(N_FFT);
    const off = (N_FFT - t.window.length) >> 1;
    t.window.forEach((v, i) => (this.win[off + i] = v));
    this.cos = new Float64Array(N_FFT / 2);
    this.sin = new Float64Array(N_FFT / 2);
    for (let i = 0; i < N_FFT / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / N_FFT);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / N_FFT);
    }
    this.rev = new Uint16Array(N_FFT);
    const bitsN = Math.log2(N_FFT);
    for (let i = 0; i < N_FFT; i++) {
      let r = 0;
      for (let b = 0; b < bitsN; b++) r |= ((i >> b) & 1) << (bitsN - 1 - b);
      this.rev[i] = r;
    }
  }

  compute(pcm: Float32Array): Features {
    const n = pcm.length;
    const pad = N_FFT / 2;
    const xp = new Float64Array(n + 2 * pad);
    if (n > 0) {
      xp[pad] = pcm[0]!;
      for (let i = 1; i < n; i++) xp[pad + i] = pcm[i]! - PREEMPH * pcm[i - 1]!;
    }
    // numpy float32 arithmetic for the pre-emphasis (x is float32 in the lab code)
    for (let i = 0; i < n; i++) xp[pad + i] = Math.fround(xp[pad + i]!);
    const frames = n > 0 ? 1 + Math.floor((xp.length - N_FFT) / HOP) : 0;
    const bins = N_FFT / 2 + 1;
    const nm = this.nMels;
    const mel = new Float64Array(nm * frames);
    const re = new Float64Array(N_FFT);
    const im = new Float64Array(N_FFT);
    const pow = new Float64Array(bins);
    for (let f = 0; f < frames; f++) {
      const s = f * HOP;
      for (let i = 0; i < N_FFT; i++) {
        const j = this.rev[i]!;
        re[j] = xp[s + i]! * this.win[i]!;
        im[j] = 0;
      }
      this.fft(re, im);
      for (let k = 0; k < bins; k++) pow[k] = re[k]! * re[k]! + im[k]! * im[k]!;
      for (let m = 0; m < nm; m++) {
        let acc = 0;
        const row = m * bins;
        for (let k = 0; k < bins; k++) acc += this.fb[row + k]! * pow[k]!;
        mel[m * frames + f] = Math.log(acc + LOG_GUARD);
      }
    }
    const out = new Float32Array(nm * frames);
    for (let m = 0; m < nm; m++) {
      const o = m * frames;
      let mean = 0;
      for (let f = 0; f < frames; f++) mean += mel[o + f]!;
      mean /= frames || 1;
      let v = 0;
      for (let f = 0; f < frames; f++) v += (mel[o + f]! - mean) ** 2;
      const sd = Math.sqrt(v / (frames || 1)) + STD_EPS;
      for (let f = 0; f < frames; f++) out[o + f] = (mel[o + f]! - mean) / sd;
    }
    return { data: out, nMels: nm, frames };
  }

  /** in-place iterative radix-2 FFT; input already in bit-reversed order */
  private fft(re: Float64Array, im: Float64Array) {
    for (let size = 2; size <= N_FFT; size <<= 1) {
      const half = size >> 1;
      const step = N_FFT / size;
      for (let i = 0; i < N_FFT; i += size) {
        for (let j = 0; j < half; j++) {
          const c = this.cos[j * step]!;
          const sn = this.sin[j * step]!;
          const a = i + j;
          const b = a + half;
          const tr = re[b]! * c - im[b]! * sn;
          const ti = re[b]! * sn + im[b]! * c;
          re[b] = re[a]! - tr;
          im[b] = im[a]! - ti;
          re[a] = re[a]! + tr;
          im[a] = im[a]! + ti;
        }
      }
    }
  }
}
