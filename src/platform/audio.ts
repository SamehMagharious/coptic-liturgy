/**
 * Audio playback behind a tiny interface, over one shared HTMLAudioElement.
 * - Time is published on every animation frame while playing (smooth highlight),
 *   and on media events otherwise (timeupdate keeps going when the screen is locked).
 * - Lock-screen / headset controls via the Media Session API where available.
 * The native apps can swap in a Capacitor audio plugin behind the same interface.
 */
export interface PlayerState {
  src: string | null;
  playing: boolean;
  loading: boolean;
  t: number;
  duration: number;
  rate: number;
  ended: boolean;
  error: string | null;
}

export interface TrackMeta {
  title: string;
  artist: string;
  album: string;
}

export interface AudioPlayer {
  get(): PlayerState;
  subscribe(fn: () => void): () => void;
  load(src: string, meta: TrackMeta, startAt?: number): void;
  play(): Promise<void>;
  pause(): void;
  toggle(): void;
  seek(t: number): void;
  skip(dt: number): void;
  setRate(r: number): void;
  stop(): void;
}

const INITIAL: PlayerState = {
  src: null,
  playing: false,
  loading: false,
  t: 0,
  duration: 0,
  rate: 1,
  ended: false,
  error: null,
};

export function createHtmlAudioPlayer(): AudioPlayer {
  let state: PlayerState = INITIAL;
  let el: HTMLAudioElement | null = null;
  let raf = 0;
  const listeners = new Set<() => void>();
  const set = (patch: Partial<PlayerState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };

  const tick = () => {
    if (!el) return;
    if (Math.abs(el.currentTime - state.t) > 0.03) set({ t: el.currentTime });
    raf = state.playing ? requestAnimationFrame(tick) : 0;
  };
  const startTicking = () => {
    if (!raf && typeof requestAnimationFrame === "function") raf = requestAnimationFrame(tick);
  };

  const element = () => {
    if (el) return el;
    el = new Audio();
    el.preload = "auto";
    el.addEventListener("playing", () => {
      set({ playing: true, loading: false, ended: false, error: null });
      startTicking();
    });
    el.addEventListener("pause", () => set({ playing: false, t: el!.currentTime }));
    el.addEventListener("waiting", () => set({ loading: true }));
    el.addEventListener("canplay", () => set({ loading: false }));
    el.addEventListener("timeupdate", () => set({ t: el!.currentTime }));
    el.addEventListener("durationchange", () => set({ duration: Number.isFinite(el!.duration) ? el!.duration : state.duration }));
    el.addEventListener("ratechange", () => set({ rate: el!.playbackRate }));
    el.addEventListener("ended", () => set({ playing: false, ended: true, t: el!.duration || state.t }));
    el.addEventListener("error", () =>
      set({ playing: false, loading: false, error: el!.error ? `media-${el!.error.code}` : "media" }),
    );
    return el;
  };

  const session = () => (typeof navigator !== "undefined" && "mediaSession" in navigator ? navigator.mediaSession : null);

  const api: AudioPlayer = {
    get: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    load(src, meta, startAt = 0) {
      const a = element();
      if (state.src !== src) {
        a.src = src;
        a.playbackRate = state.rate;
        set({ ...INITIAL, rate: state.rate, src, loading: true, t: startAt });
        if (startAt) a.currentTime = startAt;
      }
      const ms = session();
      if (ms && typeof MediaMetadata !== "undefined") {
        ms.metadata = new MediaMetadata(meta);
        const h = (action: MediaSessionAction, fn: MediaSessionActionHandler) => {
          try {
            ms.setActionHandler(action, fn);
          } catch {
            /* unsupported action */
          }
        };
        h("play", () => void api.play());
        h("pause", () => api.pause());
        h("seekbackward", (d) => api.skip(-(d.seekOffset ?? 10)));
        h("seekforward", (d) => api.skip(d.seekOffset ?? 10));
        h("seekto", (d) => d.seekTime != null && api.seek(d.seekTime));
      }
    },
    async play() {
      const a = element();
      set({ loading: a.readyState < 3, error: null });
      try {
        await a.play();
      } catch (e) {
        // NotAllowedError (no user gesture) or unsupported source
        set({ playing: false, loading: false, error: (e as Error).name || "play" });
      }
    },
    pause() {
      el?.pause();
    },
    toggle() {
      if (state.playing) api.pause();
      else void api.play();
    },
    seek(t) {
      const a = element();
      const d = state.duration || a.duration || Infinity;
      const x = Math.max(0, Math.min(t, Number.isFinite(d) ? d - 0.05 : t));
      a.currentTime = x;
      set({ t: x, ended: false });
    },
    skip(dt) {
      api.seek((el?.currentTime ?? state.t) + dt);
    },
    setRate(r) {
      const a = element();
      a.playbackRate = r;
      set({ rate: r });
    },
    stop() {
      if (el) {
        el.pause();
        el.removeAttribute("src");
        el.load();
      }
      cancelAnimationFrame(raf);
      raf = 0;
      set({ ...INITIAL, rate: state.rate });
      const ms = session();
      if (ms) ms.metadata = null;
    },
  };
  return api;
}

export const player: AudioPlayer = createHtmlAudioPlayer();
