/**
 * Microphone capture for the on-device listening engine (Find my place, beta).
 * getUserMedia with the browser's speech processing turned OFF (echo cancellation, noise suppression and automatic
 * gain would distort a church's sound; iOS Safari may ignore some of these hints) → AudioWorklet (ScriptProcessor
 * fallback) → resampled to 16 kHz mono → a ring buffer addressed by absolute sample index.
 *
 * iOS: `startMic` must be called directly from a tap — the AudioContext is created and resumed inside that call.
 */

export const MIC_RATE = 16000;

/** 16 kHz samples addressed by absolute index since capture started. */
export class PcmRing {
  private readonly buf: Float32Array;
  /** samples written since the start */
  total = 0;
  constructor(seconds = 40) {
    this.buf = new Float32Array(seconds * MIC_RATE);
  }
  get capacity(): number {
    return this.buf.length;
  }
  push(x: Float32Array): void {
    const n = this.buf.length;
    for (let i = 0; i < x.length; i++) this.buf[(this.total + i) % n] = x[i]!;
    this.total += x.length;
  }
  /** Copy of samples [from, to) (absolute indices); parts that are gone or not yet written are zeros. */
  read(from: number, to: number): Float32Array {
    const out = new Float32Array(Math.max(0, to - from));
    const n = this.buf.length;
    const lo = Math.max(from, this.total - n, 0);
    const hi = Math.min(to, this.total);
    for (let i = lo; i < hi; i++) out[i - from] = this.buf[i % n]!;
    return out;
  }
}

/**
 * Streaming resampler: windowed-sinc low-pass (when downsampling) + linear interpolation.
 * Good enough for speech features (80 mel bands up to 8 kHz).
 */
export class StreamResampler {
  private readonly step: number;
  private readonly taps: Float32Array | null;
  private hist: Float32Array;
  /** position of the next output sample, in input samples relative to the start of `hist` */
  private pos = 0;
  constructor(readonly inRate: number, readonly outRate = MIC_RATE) {
    this.step = inRate / outRate;
    if (inRate > outRate * 1.01) {
      const N = 63;
      const fc = (0.45 * outRate) / inRate; // cycles per input sample, a little below the new Nyquist
      const h = new Float32Array(N);
      let sum = 0;
      for (let i = 0; i < N; i++) {
        const m = i - (N - 1) / 2;
        const sinc = m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m);
        const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (N - 1));
        h[i] = sinc * w;
        sum += h[i]!;
      }
      for (let i = 0; i < N; i++) h[i]! /= sum;
      this.taps = h;
    } else this.taps = null;
    this.hist = new Float32Array(this.taps ? this.taps.length - 1 : 0);
  }

  process(x: Float32Array): Float32Array {
    // filter (keeping the last N-1 inputs as history so blocks join seamlessly)
    let y: Float32Array;
    if (this.taps) {
      const h = this.taps, N = h.length;
      const z = new Float32Array(this.hist.length + x.length);
      z.set(this.hist);
      z.set(x, this.hist.length);
      y = new Float32Array(x.length);
      for (let i = 0; i < x.length; i++) {
        let acc = 0;
        for (let k = 0; k < N; k++) acc += h[k]! * z[i + k]!;
        y[i] = acc;
      }
      this.hist = z.slice(z.length - (N - 1));
    } else y = x;
    // linear interpolation over the filtered stream; carry one sample for continuity
    const src = this.carry ? concat(this.carry, y) : y;
    const out: number[] = [];
    while (this.pos + 1 < src.length) {
      const i = Math.floor(this.pos), f = this.pos - i;
      out.push(src[i]! * (1 - f) + src[i + 1]! * f);
      this.pos += this.step;
    }
    const keepFrom = Math.min(Math.floor(this.pos), src.length - 1);
    this.carry = src.slice(keepFrom);
    this.pos -= keepFrom;
    return Float32Array.from(out);
  }
  private carry: Float32Array | null = null;
}

function concat(a: Float32Array, b: Float32Array): Float32Array {
  const z = new Float32Array(a.length + b.length);
  z.set(a);
  z.set(b, a.length);
  return z;
}

export type MicStatus = "running" | "interrupted" | "ended";

export interface MicHandle {
  ring: PcmRing;
  /** input rate of the device (before resampling) */
  inputRate: number;
  /** recent level in dBFS (−100 = silence) */
  level(): number;
  /** ms timestamp of the last block received */
  lastBlockAt(): number;
  status(): MicStatus;
  /** what the browser actually applied (iOS may ignore the requested processing) */
  settings: MediaTrackSettings;
  /** try to resume after an interruption (call from a tap or on visibility) */
  resume(): Promise<void>;
  stop(): void;
}

const WORKLET = `
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.n++] = ch[i];
        if (this.n === this.buf.length) { this.port.postMessage(this.buf); this.buf = new Float32Array(2048); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor("coptic-mic-tap", Tap);
`;

export function micSupported(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== "undefined";
}

/** Call directly from a tap. Rejects with Error("not_granted") when permission is refused. */
export async function startMic(onStatus?: (s: MicStatus) => void): Promise<MicHandle> {
  const AC = AudioContext;
  const ctx = new AC(); // created inside the tap (iOS)
  const resumed = ctx.resume().catch(() => undefined);
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
  } catch (e) {
    void ctx.close();
    const name = (e as DOMException)?.name;
    throw new Error(name === "NotAllowedError" || name === "SecurityError" ? "not_granted" : "mic_failed");
  }
  await resumed;
  const track = stream.getAudioTracks()[0]!;
  const ring = new PcmRing(40);
  const rs = new StreamResampler(ctx.sampleRate, MIC_RATE);
  let lastAt = performance.now();
  let rms = 0;
  let status: MicStatus = "running";
  const setStatus = (s: MicStatus) => {
    if (s !== status) {
      status = s;
      onStatus?.(s);
    }
  };

  const onBlock = (x: Float32Array) => {
    lastAt = performance.now();
    let e = 0;
    for (let i = 0; i < x.length; i++) e += x[i]! * x[i]!;
    rms = 0.7 * rms + 0.3 * Math.sqrt(e / Math.max(1, x.length));
    ring.push(rs.process(x));
  };

  const src = ctx.createMediaStreamSource(stream);
  let node: AudioNode;
  let cleanupNode = () => {};
  try {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const w = new AudioWorkletNode(ctx, "coptic-mic-tap", { numberOfInputs: 1, numberOfOutputs: 0 });
    w.port.onmessage = (ev: MessageEvent<Float32Array>) => onBlock(ev.data);
    node = w;
    cleanupNode = () => (w.port.onmessage = null);
  } catch {
    // older browsers: ScriptProcessor (deprecated but widely available)
    const sp = ctx.createScriptProcessor(4096, 1, 1);
    sp.onaudioprocess = (ev) => onBlock(new Float32Array(ev.inputBuffer.getChannelData(0)));
    sp.connect(ctx.destination); // needed for onaudioprocess to fire; it outputs silence
    node = sp;
    cleanupNode = () => (sp.onaudioprocess = null);
  }
  src.connect(node);

  // interruptions: phone calls / Siri / another app taking the audio session, page hidden, track ended
  ctx.onstatechange = () => {
    const st = ctx.state as string;
    if (st === "running") setStatus("running");
    else if (st === "suspended" || st === "interrupted") setStatus("interrupted");
  };
  track.onended = () => setStatus("ended");
  track.onmute = () => setStatus("interrupted");
  track.onunmute = () => setStatus("running");
  const onVis = () => {
    if (document.visibilityState === "visible" && status !== "ended") void ctx.resume().catch(() => undefined);
  };
  document.addEventListener("visibilitychange", onVis);

  return {
    ring,
    inputRate: ctx.sampleRate,
    settings: track.getSettings(),
    level: () => (performance.now() - lastAt > 1000 ? -100 : rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100),
    lastBlockAt: () => lastAt,
    status: () => status,
    async resume() {
      if (status !== "ended") await ctx.resume().catch(() => undefined);
    },
    stop() {
      document.removeEventListener("visibilitychange", onVis);
      cleanupNode();
      try {
        src.disconnect();
        node.disconnect();
      } catch {
        /* already disconnected */
      }
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => undefined);
      setStatus("ended");
    },
  };
}
