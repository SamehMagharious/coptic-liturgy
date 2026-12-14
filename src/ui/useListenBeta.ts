/**
 * Find my place, beta engine (docs/LOCATE2.md): microphone → on-device acoustic model (worker) → Locator2.
 * Every 5 s the model runs on the last 8 s of audio (3 s context + 5 s new) and keeps the newest 5 s of
 * posteriors; the locator reads a rolling window of the last 20 s plus the model's own greedy words.
 *
 * mode "find":   listen until a part is confirmed (or 4 minutes), then stop and show it.
 * mode "follow": keep listening; a confirmed part ≤ 3 parts ahead becomes current, anything else asks.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { fractionSeasonsFor } from "../domain/locate2/seasons";
import type { LiturgicalContext } from "../domain/calendar/context";
import type { Liturgy } from "../domain/content/schema";
import { buildLocateIndex, followDecision, loadLocateExtras } from "../domain/locate";
import { Locator2, type LocateState, type WordStats } from "../domain/locate2/locator";
import { roundHalfEven } from "../domain/locate2/layout";
import { loadDurations, loadFractions, loadTokenText, loadWsOffsets, type ModelId } from "../domain/locate2/data";
import { buildWordText } from "../domain/locate2/words";
import type { PlacedItem } from "../domain/navigation";
import type { AcousticModel } from "../platform/acoustic";
import { fetchManifest, isModelCached, type LoadProgress } from "../platform/acoustic/loader";
import { argmaxRows, MODEL_BYTES } from "../platform/acoustic/manifest";
import { MIC_RATE, micSupported, startMic, type MicHandle } from "../platform/mic";

export type BetaPhase = "idle" | "preparing" | "listening" | "found" | "unsure";

export interface BetaDiag {
  model: ModelId | null;
  modelMs: number;
  locateMs: number;
  updates: number;
  skipped: number;
  inputRate: number;
  processing: string; // what the browser applied to the mic, e.g. "ec off · ns off · agc off"
  /** word spotting (Arabic model): words heard / matched to liturgy words in the last 60 s, recent matches */
  words: WordStats | null;
}

export interface BetaState {
  supported: boolean;
  phase: BetaPhase;
  mode: "find" | "follow";
  seconds: number;
  /** dBFS, −100 = silence */
  level: number;
  loc: LocateState | null;
  heard: string;
  ask: string | null;
  /** error code: not_granted | mic_failed | mic_ended | model_failed | crashed */
  error: string | null;
  notHearing: boolean;
  interrupted: boolean;
  /** null = unknown yet */
  cached: Record<ModelId, boolean | null>;
  download: LoadProgress | null;
  lowMemory: boolean;
  diag: BetaDiag;
}

export const MODEL_FOR_LANG: Record<"ar" | "en", ModelId> = { ar: "fc-ar", en: "en-small" };
export { MODEL_BYTES };

const HOP = 5; // seconds between updates
const LEFT = 3; // seconds of context before each 5 s block
const WINDOW = 20; // seconds the locator looks back
const WORDS_WINDOW = 60; // seconds of heard words for word spotting (lab iteration 5)
const FIND_MAX_S = 240;
const WATCHDOG_S = 15;
const MAX_BACKLOG = 3; // blocks; beyond this the phone is too slow and we skip ahead

/** Is the beta engine available in this build/browser? (not in the single-file build or the native app yet) */
export function betaSupported(): boolean {
  if (import.meta.env.MODE === "single") return false;
  const cap = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) return false;
  return (
    typeof Worker !== "undefined" &&
    typeof WebAssembly !== "undefined" &&
    typeof caches !== "undefined" &&
    !!globalThis.crypto?.subtle &&
    micSupported() &&
    typeof AudioWorkletNode !== "undefined"
  );
}

const INITIAL: BetaState = {
  supported: false,
  phase: "idle",
  mode: "find",
  seconds: 0,
  level: -100,
  loc: null,
  heard: "",
  ask: null,
  error: null,
  notHearing: false,
  interrupted: false,
  cached: { "fc-ar": null, "en-small": null },
  download: null,
  lowMemory: false,
  diag: { model: null, modelMs: 0, locateMs: 0, updates: 0, skipped: 0, inputRate: 0, processing: "", words: null },
};

const baseUrl = () => new URL(import.meta.env.BASE_URL, document.baseURI).href;

export function useListenBeta(opts: {
  liturgy: Liturgy | null;
  placed: PlacedItem[];
  day: LiturgicalContext;
  massLang: "ar" | "en";
  currentId: string | null;
  onMove: (itemId: string) => void;
}) {
  const [state, setState] = useState<BetaState>(() => ({
    ...INITIAL,
    supported: typeof window !== "undefined" && betaSupported(),
    lowMemory: ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4,
  }));
  const latest = useRef(opts);
  latest.current = opts;

  const models = useRef(new Map<ModelId, Promise<AcousticModel>>());
  const run = useRef<Run | null>(null);

  /** Which models are already on the device. */
  const refreshCached = useCallback(async () => {
    if (!betaSupported()) return;
    for (const id of ["fc-ar", "en-small"] as const) {
      try {
        const ok = await isModelCached(await fetchManifest(baseUrl(), id));
        setState((st) => ({ ...st, cached: { ...st.cached, [id]: ok } }));
      } catch {
        setState((st) => ({ ...st, cached: { ...st.cached, [id]: false } }));
      }
    }
  }, []);
  useEffect(() => {
    void refreshCached();
  }, [refreshCached]);

  /** Load (and on first use download) a model; kept in memory for the session. */
  const ensureModel = useCallback((id: ModelId): Promise<AcousticModel> => {
    let p = models.current.get(id);
    if (!p) {
      // the worker (onnxruntime-web + its .wasm) is only bundled for builds that can run the beta
      p =
        import.meta.env.MODE === "single"
          ? Promise.reject(new Error("beta engine not available in this build"))
          : import("../platform/acoustic").then((A) =>
              A.loadAcousticModel(id, {
                base: baseUrl(),
                onProgress: (pr) => setState((st) => ({ ...st, download: pr.fromCache ? null : pr })),
              }),
            );
      models.current.set(id, p);
      p.then(
        () => setState((st) => ({ ...st, download: null, cached: { ...st.cached, [id]: true } })),
        () => models.current.delete(id),
      );
    }
    return p;
  }, []);

  /** Explicit download (the user agreed on the download card). */
  const download = useCallback(
    (lang: "ar" | "en") => {
      const id = MODEL_FOR_LANG[lang];
      setState((st) => ({ ...st, error: null, download: { loaded: 0, total: MODEL_BYTES[id], fromCache: false } }));
      ensureModel(id).catch((e: Error) => setState((st) => ({ ...st, download: null, error: errCode(e) })));
    },
    [ensureModel],
  );

  const stop = useCallback((phase?: BetaPhase) => {
    const r = run.current;
    run.current = null;
    r?.dispose();
    setState((st) => ({
      ...st,
      phase: phase ?? (st.phase === "found" || st.phase === "unsure" ? st.phase : "idle"),
      level: -100,
      notHearing: false,
      interrupted: false,
    }));
  }, []);

  useEffect(
    () => () => {
      run.current?.dispose();
      run.current = null;
      for (const p of models.current.values()) p.then((m) => m.dispose(), () => undefined);
    },
    [],
  );

  const onCrash = useCallback(
    (id: ModelId, e: Error) => {
      // the worker may have run out of memory: drop it so the next start loads a fresh one
      models.current.get(id)?.then((m) => m.dispose(), () => undefined);
      models.current.delete(id);
      stop("idle");
      setState((st) => ({ ...st, error: /disposed/.test(e.message) ? st.error : "crashed" }));
    },
    [stop],
  );

  /**
   * Must be called directly from a tap (the microphone's AudioContext starts inside it).
   * hint: the part to search around ("we're around here"); null = anywhere in today's liturgy.
   */
  const start = useCallback(
    (mode: "find" | "follow", lang: "ar" | "en", hint: string | null) => {
      const { liturgy } = latest.current;
      if (!liturgy) return;
      run.current?.dispose();
      const id = MODEL_FOR_LANG[lang];
      const micP = startMic((s) =>
        setState((st) => ({ ...st, interrupted: s === "interrupted", error: s === "ended" && run.current ? "mic_ended" : st.error })),
      );
      setState((st) => ({
        ...st,
        mode,
        phase: "preparing",
        seconds: 0,
        loc: null,
        heard: "",
        ask: null,
        error: null,
        notHearing: false,
        diag: { ...INITIAL.diag, model: id },
      }));
      const r = new Run(mode, setState, () => latest.current, (e) => onCrash(id, e), (fin) => stop(fin));
      run.current = r;
      r.boot(micP, ensureModel(id), buildLocator(liturgy, latest.current, id, lang, hint)).catch((e: Error) => {
        if (run.current !== r) return;
        run.current = null;
        r.dispose();
        setState((st) => ({ ...st, phase: "idle", error: errCode(e) }));
      });
    },
    [ensureModel, onCrash, stop],
  );

  const switchToFollow = useCallback(() => setState((st) => ({ ...st, mode: "follow", ask: null })), []);
  const dismissAsk = useCallback(() => setState((st) => ({ ...st, ask: null })), []);
  const reset = useCallback(() => {
    stop("idle");
    setState((st) => ({ ...st, phase: "idle", loc: null, heard: "", ask: null, error: null }));
  }, [stop]);
  const resume = useCallback(() => void run.current?.mic?.resume(), []);

  return { state, start, stop, download, switchToFollow, dismissAsk, reset, resume, refreshCached };
}

function errCode(e: Error): string {
  const m = e.message || "";
  if (m === "not_granted" || m === "mic_failed") return m;
  return "model_failed";
}

async function buildLocator(
  liturgy: Liturgy,
  o: { placed: PlacedItem[]; day: LiturgicalContext },
  id: ModelId,
  lang: "ar" | "en",
  hint: string | null,
): Promise<{ loc: Locator2; activeIds: string[] }> {
  const [tokens, durations, extras, fractions, wsOffsets] = await Promise.all([
    loadTokenText(id),
    loadDurations(),
    loadLocateExtras("st-basil"),
    id === "fc-ar" ? loadFractions() : Promise.resolve([]),
    id === "fc-ar" ? loadWsOffsets(id) : Promise.resolve({}),
  ]);
  const order = liturgy.sections.flatMap((s) => s.items.map((i) => i.id));
  const activeIds = o.placed.filter((p) => p.active).map((p) => p.item.id);
  const loc = new Locator2({
    model: id,
    order,
    activeItemIds: activeIds,
    tokens,
    durations: durations[lang],
    fractionSeasons: fractionSeasonsFor(o.day),
    textIndex: buildLocateIndex(liturgy, extras),
    // word spotting (Arabic model): fuzzy-matched words aligned in order against today's Arabic + Coptic words
    words: id === "fc-ar" ? buildWordText(liturgy, fractions) : undefined,
    wsOffsets,
  });
  loc.reset(hint ?? undefined);
  return { loc, activeIds };
}

type SetState = (f: (s: BetaState) => BetaState) => void;

/** One listening session: owns the mic, the 5-second clock, the posterior window and the locator. */
class Run {
  mic: MicHandle | null = null;
  private model: AcousticModel | null = null;
  private loc: Locator2 | null = null;
  private activeIds: string[] = [];
  private timer = 0;
  private disposed = false;
  private busy = false;
  /** absolute 16 kHz sample index where block 0 starts */
  private s0 = 0;
  /** next block to process; blocks are numbered from the (re)start */
  private k = 0;
  /** block index at the last (re)start of the window (after a skip) */
  private kStart = 0;
  /** posterior frames of the current window, with the global frame index of frames[0] */
  private frames: Float32Array[] = [];
  private frame0 = 0;
  private texts: { end: number; text: string }[] = [];
  /** words of each 5 s block, for word spotting (last WORDS_WINDOW s) */
  private blockWords: { start: number; words: string[] }[] = [];
  private startedAt = 0;
  private lastResultAt = 0;

  constructor(
    private readonly mode: "find" | "follow",
    private readonly set: SetState,
    private readonly ctx: () => { placed: PlacedItem[]; currentId: string | null; onMove: (id: string) => void },
    private readonly crash: (e: Error) => void,
    private readonly finish: (phase: BetaPhase) => void,
  ) {}

  async boot(micP: Promise<MicHandle>, modelP: Promise<AcousticModel>, locP: Promise<{ loc: Locator2; activeIds: string[] }>) {
    const mic = await micP;
    if (this.disposed) return mic.stop();
    this.mic = mic;
    const s = mic.settings as MediaTrackSettings & Record<string, unknown>;
    const flag = (k: string, label: string) => (k in s ? `${label} ${s[k] ? "on" : "off"}` : `${label} ?`);
    this.set((st) => ({
      ...st,
      diag: {
        ...st.diag,
        inputRate: mic.inputRate,
        processing: [flag("echoCancellation", "ec"), flag("noiseSuppression", "ns"), flag("autoGainControl", "agc")].join(" · "),
      },
    }));
    const [model, l] = await Promise.all([modelP, locP]);
    if (this.disposed) return;
    this.model = model;
    this.loc = l.loc;
    this.activeIds = l.activeIds;
    this.s0 = Math.max(0, mic.ring.total);
    this.startedAt = this.lastResultAt = performance.now();
    this.set((st) => ({ ...st, phase: "listening", download: null }));
    this.timer = window.setInterval(() => this.tick(), 250);
  }

  private tick() {
    if (this.disposed || !this.mic) return;
    const now = performance.now();
    const seconds = Math.floor((now - this.startedAt) / 1000);
    const level = this.mic.level();
    const silentFor = (now - this.mic.lastBlockAt()) / 1000;
    const notHearing = silentFor > WATCHDOG_S || (now - this.lastResultAt) / 1000 > WATCHDOG_S + HOP;
    this.set((st) =>
      st.seconds === seconds && Math.abs(st.level - level) < 1.5 && st.notHearing === notHearing ? st : { ...st, seconds, level, notHearing },
    );
    if (this.mode === "find" && seconds >= FIND_MAX_S) {
      this.finish("unsure");
      return;
    }
    if (!this.busy) void this.process();
  }

  private async process() {
    const mic = this.mic!, model = this.model!, loc = this.loc!;
    const hop = HOP * MIC_RATE;
    const available = Math.floor((mic.ring.total - this.s0) / hop); // complete blocks
    if (available <= this.k) return;
    if (available - this.k > MAX_BACKLOG) {
      // too slow (or the page slept): jump to the newest block and start a fresh window
      this.k = available - 1;
      this.kStart = this.k;
      this.frames = [];
      this.texts = [];
      this.blockWords = [];
      this.set((st) => ({ ...st, diag: { ...st.diag, skipped: st.diag.skipped + 1 } }));
    }
    this.busy = true;
    const k = this.k++;
    try {
      const a = this.s0 + k * hop;
      const lo = Math.max(0, a - LEFT * MIC_RATE);
      const pcm = mic.ring.read(lo, a + hop);
      const { lp, T, ms } = await model.logProbs(pcm);
      if (this.disposed) return;
      this.lastResultAt = performance.now();
      const V = model.vocabSize, fps = model.fps;
      // keep the newest 5 s of frames (lab emit_small.py: absolute rounding so blocks tile exactly)
      const keep = roundHalfEven(((k + 1) * HOP) * fps) - roundHalfEven(k * HOP * fps);
      const n = keep > 0 && keep <= T ? keep : Math.min(1, T);
      const block = lp.slice((T - n) * V, T * V);
      if (k === this.kStart) this.frame0 = roundHalfEven(k * HOP * fps);
      this.frames.push(block);
      const text = model.decode(argmaxRows(block, n, V));
      const tEnd = (k + 1) * HOP;
      this.texts.push({ end: tEnd, text });
      this.blockWords.push({ start: k * HOP, words: text ? text.split(" ") : [] });
      this.blockWords = this.blockWords.filter((b) => b.start >= tEnd - WORDS_WINDOW);
      // rolling window: the last ≤ 20 s since the (re)start
      const L = Math.min(WINDOW, (k + 1 - this.kStart) * HOP);
      const fa = roundHalfEven((tEnd - L) * fps), fb = roundHalfEven(tEnd * fps);
      const all = this.concatFrames(V);
      const from = fa - this.frame0, to = Math.min(fb - this.frame0, all.length / V);
      const win = all.subarray(Math.max(0, from) * V, to * V);
      this.trim(fa, V);
      this.texts = this.texts.filter((x) => x.end > tEnd - WINDOW);
      const heard = this.texts.map((x) => x.text).join(" ").replace(/\s+/g, " ").trim();
      const t0 = performance.now();
      const words = this.blockWords.flatMap((b) => b.words);
      const state = loc.update(win, win.length / V, V, fps, heard, words);
      const locateMs = performance.now() - t0;
      this.onState(state, heard, ms, locateMs);
    } catch (e) {
      if (!this.disposed) this.crash(e as Error);
    } finally {
      this.busy = false;
    }
  }

  private concatFrames(V: number): Float32Array {
    if (this.frames.length === 1) return this.frames[0]!;
    const total = this.frames.reduce((s, f) => s + f.length, 0);
    const out = new Float32Array(total);
    let o = 0;
    for (const f of this.frames) {
      out.set(f, o);
      o += f.length;
    }
    this.frames = [out];
    void V;
    return out;
  }

  /** drop frames that can no longer be in any window */
  private trim(firstNeeded: number, V: number) {
    const all = this.frames[0];
    if (!all) return;
    const drop = firstNeeded - this.frame0;
    if (drop > 0 && drop * V < all.length) {
      this.frames = [all.slice(drop * V)];
      this.frame0 += drop;
    }
  }

  private onState(loc: LocateState, heard: string, modelMs: number, locateMs: number) {
    const { placed, currentId, onMove } = this.ctx();
    let ask: string | null | undefined;
    if (this.mode === "follow" && loc.kind === "confirmed") {
      const ids = placed.filter((p) => p.active).map((p) => p.item.id);
      const d = followDecision(ids.length ? ids : this.activeIds, currentId, { best: { itemId: loc.itemId, p: loc.conf }, confident: true });
      if (d === "move") onMove(loc.itemId);
      else if (d === "ask") ask = loc.itemId;
    }
    this.set((st) => ({
      ...st,
      loc,
      heard,
      ask: ask === undefined ? st.ask : ask,
      diag: { ...st.diag, modelMs, locateMs, updates: st.diag.updates + 1, words: this.loc?.wordStats ?? null },
    }));
    if (this.mode === "find" && loc.kind === "confirmed") this.finish("found");
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    window.clearInterval(this.timer);
    this.mic?.stop();
    this.mic = null;
  }
}
