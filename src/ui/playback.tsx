/**
 * Playback session: which item/recording is open, the cues in effect (manifest, the
 * user's saved timings, or a tap-along draft), and the line being sung now.
 *
 * Re-render budget: the current line is read from the player with a selector that
 * returns the cue index, so React re-renders only when the line changes — the time
 * itself (every frame) is only consumed by the player bar.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Item } from "../domain/content/schema";
import type { AudioManifest, Cue, Recording, Tone } from "../domain/audio/schema";
import { loadAudioManifest, pickRecording, recordingsFor, tonesOf } from "../domain/audio/repository";
import { cueIndexAt, effectiveCues, itemLines, lineKey, markNext, mergeDraft, timeOfLine, type ItemLine, type LineRef } from "../domain/audio/cues";
import { player, type PlayerState } from "../platform/audio";
import { timingsStore, useSavedTimings } from "../state/timings";

export type TimingMode = "off" | "tapping";

export interface PlaybackSession {
  item: Item;
  recording: Recording;
  recordings: Recording[];
  /** The selected day's tune, and whether the playing recording is in it (or was chosen). */
  dayTone: Tone;
  toneMatched: boolean;
  lines: ItemLine[];
  cues: Cue[]; // cues in effect (draft while tapping)
  baseCues: Cue[]; // manifest's
  hasSaved: boolean; // user's own timings exist
  timing: TimingMode;
  draft: Cue[];
}

interface Library {
  manifest: AudioManifest | null;
  has(itemId: string): boolean;
  open(item: Item): void;
  playingItemId: string | null;
  /** Tune the item's play button would start, when the item has more than one tune. */
  toneOf(itemId: string): Tone | null;
}

interface Now {
  session: PlaybackSession | null;
  cue: LineRef | null;
  seekLine(ref: LineRef): void;
}

export const LibraryContext = createContext<Library>({ manifest: null, has: () => false, open: () => {}, playingItemId: null, toneOf: () => null });
export const NowContext = createContext<Now>({ session: null, cue: null, seekLine: () => {} });

export const useLibrary = () => useContext(LibraryContext);
export const useNow = () => useContext(NowContext);

export function usePlayerState(): PlayerState {
  return useSyncExternalStore(player.subscribe, player.get, player.get);
}

/** All playback state, owned by App. */
export function usePlayback(opts: {
  liturgyTitle: string;
  L: (x: { ar: string; en?: string }) => string;
  cantorName: (key: string) => string;
  /** Tune of the selected day (the day picker's day, not necessarily today). */
  dayTone: Tone;
}) {
  const [manifest, setManifest] = useState<AudioManifest | null>(null);
  const [open, setOpen] = useState<{ item: Item; recId: string } | null>(null);
  const [timing, setTiming] = useState<TimingMode>("off");
  const [draft, setDraft] = useState<Cue[]>([]);
  // Explicit tune/cantor choices, per item, for this app session only: reopening an item
  // after a reload starts from the day's tune again.
  const choices = useRef(new Map<string, string>());

  useEffect(() => {
    loadAudioManifest("st-basil").then(setManifest, () => setManifest(null));
  }, []);

  const recordings = useMemo(() => (manifest && open ? recordingsFor(manifest, open.item.id) : []), [manifest, open]);
  const recording = recordings.find((r) => r.id === open?.recId) ?? recordings[0] ?? null;
  const saved = useSavedTimings(recording?.id ?? null);

  const session: PlaybackSession | null = useMemo(() => {
    if (!open || !recording) return null;
    const lines = itemLines(open.item);
    const cues = timing === "tapping" ? draft : effectiveCues(recording.cues, saved?.cues);
    const toneMatched = choices.current.has(open.item.id) || recording.tone === opts.dayTone;
    return {
      item: open.item, recording, recordings, dayTone: opts.dayTone, toneMatched,
      lines, cues, baseCues: recording.cues, hasSaved: !!saved, timing, draft,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, recording, recordings, saved, timing, draft, opts.dayTone]);

  // load the chosen recording into the player
  const optsRef = useRef(opts);
  optsRef.current = opts;
  useEffect(() => {
    if (!session) return;
    const o = optsRef.current;
    player.load(new URL(session.recording.src, document.baseURI).href, {
      title: o.L(session.item.title),
      artist: o.cantorName(session.recording.cantor),
      album: o.liturgyTitle,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.recording.id]);

  const library: Library = useMemo(
    () => ({
      manifest,
      has: (id) => !!manifest && manifest.recordings.some((r) => r.item === id),
      open: (item) => {
        if (!manifest) return;
        const rec = pickRecording(recordingsFor(manifest, item.id), opts.dayTone, choices.current.get(item.id))?.recording;
        if (!rec) return;
        setTiming("off");
        setDraft([]);
        setOpen({ item, recId: rec.id });
        // play() must run inside the tap for iOS: load synchronously, then play
        player.load(new URL(rec.src, document.baseURI).href, {
          title: opts.L(item.title),
          artist: opts.cantorName(rec.cantor),
          album: opts.liturgyTitle,
        });
        void player.play();
      },
      playingItemId: open?.item.id ?? null,
      toneOf: (id) => {
        if (!manifest) return null;
        const recs = recordingsFor(manifest, id);
        if (tonesOf(recs).length < 2) return null;
        return pickRecording(recs, opts.dayTone, choices.current.get(id))?.recording.tone ?? null;
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [manifest, open?.item.id, open?.recId, opts.dayTone],
  );

  const cues = session?.cues;
  const idx = useSyncExternalStore(
    player.subscribe,
    () => (cues ? cueIndexAt(cues, player.get().t) : -1),
    () => -1,
  );
  const cueRaw = cues && idx >= 0 ? cues[idx]! : null;
  const cueKey = cueRaw ? lineKey(cueRaw) : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cue = useMemo<LineRef | null>(() => (cueRaw ? { block: cueRaw.block, line: cueRaw.line, lang: cueRaw.lang ?? "cop" } : null), [cueKey]);

  const seekLine = useCallback(
    (ref: LineRef) => {
      if (!cues || timing === "tapping") return;
      const t = timeOfLine(cues, ref);
      if (t == null) return;
      player.seek(t);
      if (!player.get().playing) void player.play();
    },
    [cues, timing],
  );

  const now: Now = useMemo(() => ({ session, cue, seekLine }), [session, cue, seekLine]);

  const actions = {
    close() {
      player.stop();
      setOpen(null);
      setTiming("off");
      setDraft([]);
    },
    chooseRecording(id: string) {
      const rec = recordings.find((r) => r.id === id);
      if (!open || !rec) return;
      choices.current.set(open.item.id, id);
      setOpen({ ...open, recId: id });
      setTiming("off");
      setDraft([]);
      player.load(new URL(rec.src, document.baseURI).href, {
        title: opts.L(open.item.title),
        artist: opts.cantorName(rec.cantor),
        album: opts.liturgyTitle,
      });
      void player.play();
    },
    startTapping() {
      setDraft([]);
      setTiming("tapping");
      player.seek(0);
      void player.play();
    },
    tap() {
      if (session) setDraft((d) => markNext(session.lines, d, player.get().t));
    },
    undo() {
      setDraft((d) => {
        const n = d.slice(0, -1);
        const back = d[d.length - 1];
        if (back) player.seek(Math.max(0, back.t - 2));
        return n;
      });
    },
    saveTapping() {
      if (session && draft.length) timingsStore.save(session.recording.id, mergeDraft(session.lines, draft, session.baseCues));
      setTiming("off");
      setDraft([]);
    },
    cancelTapping() {
      setTiming("off");
      setDraft([]);
    },
    resetTimings() {
      if (session) timingsStore.reset(session.recording.id);
    },
  };

  return { library, now, session, actions };
}

/**
 * Keep the line being sung on screen. Pauses for a few seconds after the user scrolls
 * or touches the page, so reading ahead isn't fought.
 */
export function useAutoScroll(cue: LineRef | null, enabled: boolean) {
  const lastUser = useRef(0);
  useEffect(() => {
    const mark = () => (lastUser.current = Date.now());
    const opts = { passive: true } as const;
    window.addEventListener("touchmove", mark, opts);
    window.addEventListener("wheel", mark, opts);
    window.addEventListener("keydown", mark);
    return () => {
      window.removeEventListener("touchmove", mark);
      window.removeEventListener("wheel", mark);
      window.removeEventListener("keydown", mark);
    };
  }, []);
  useEffect(() => {
    if (!enabled || !cue || Date.now() - lastUser.current < 4000) return;
    const el = document.querySelector<HTMLElement>(`[data-line="${CSS.escape(lineKey(cue))}"]`);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const top = 56 + 60; // app bar + section header
    const player = document.querySelector(".player")?.getBoundingClientRect().top ?? window.innerHeight - 64;
    const bottom = player - 24; // above the player bar
    if (r.top < top || r.bottom > bottom) el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [cue, enabled]);
}
