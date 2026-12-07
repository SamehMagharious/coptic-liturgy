/**
 * Wires a speech source to a ListenSession on a 20-second clock.
 * mode "find":   listen until confident (or 3 minutes), then stop and show the answer.
 * mode "follow": keep listening; small forward steps move the current part, bigger jumps ask.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Liturgy } from "../domain/content/schema";
import type { PlacedItem } from "../domain/navigation";
import {
  buildLocateIndex,
  followDecision,
  ListenSession,
  LISTEN_TICK_MS,
  loadLocateExtras,
  MAX_FIND_TICKS,
  type LocateIndex,
  type SessionUpdate,
} from "../domain/locate";
import { detectSpeechSource, type MassLang, type SpeechSession, type SpeechSource } from "../platform/speech";

export type ListenPhase = "idle" | "starting" | "listening" | "found" | "unsure";

export interface ListenState {
  available: boolean | null; // null while detecting
  phase: ListenPhase;
  mode: "find" | "follow";
  seconds: number;
  heard: string;
  update: SessionUpdate | null;
  ask: string | null; // follow mode: "are we at X?"
  error: string | null; // reason code
}

const INITIAL: ListenState = { available: null, phase: "idle", mode: "find", seconds: 0, heard: "", update: null, ask: null, error: null };

export function useListen(opts: {
  liturgy: Liturgy | null;
  placed: PlacedItem[];
  currentId: string | null;
  onMove: (itemId: string) => void;
}) {
  const [state, setState] = useState<ListenState>(INITIAL);
  const source = useRef<SpeechSource | null>(null);
  const index = useRef<LocateIndex | null>(null);
  const session = useRef<ListenSession | null>(null);
  const speech = useRef<SpeechSession | null>(null);
  const timers = useRef<number[]>([]);
  const latest = useRef(opts);
  latest.current = opts;

  // detect the speech source and prepare the index ahead of the tap (start must be synchronous)
  useEffect(() => {
    let live = true;
    detectSpeechSource().then((s) => {
      if (!live) return;
      source.current = s;
      setState((st) => ({ ...st, available: !!s }));
    });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (!opts.liturgy || index.current) return;
    const lit = opts.liturgy;
    loadLocateExtras("st-basil").then((ex) => {
      index.current = buildLocateIndex(lit, ex);
    });
  }, [opts.liturgy]);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearInterval(t));
    timers.current = [];
  };

  const stop = useCallback(async (phase: ListenPhase = "idle") => {
    clearTimers();
    const sp = speech.current;
    speech.current = null;
    setState((st) => ({ ...st, phase: phase === "idle" && st.phase !== "listening" ? st.phase : phase }));
    await sp?.stop().catch(() => undefined);
  }, []);

  useEffect(() => () => void stop(), [stop]);

  const onTick = useCallback(() => {
    const s = session.current;
    if (!s) return;
    const u = s.tick();
    const { placed, currentId, onMove } = latest.current;
    setState((st) => {
      if (st.mode === "find") {
        if (u.confident) {
          void stop("found");
          return { ...st, update: u, phase: "found" };
        }
        if (u.ticks >= MAX_FIND_TICKS) {
          void stop("unsure");
          return { ...st, update: u, phase: "unsure" };
        }
        return { ...st, update: u };
      }
      // follow mode
      const ids = placed.filter((p) => p.active).map((p) => p.item.id);
      const d = followDecision(ids, currentId, u);
      if (d === "move") onMove(u.best.itemId);
      return { ...st, update: u, ask: d === "ask" ? u.best.itemId : st.ask };
    });
  }, [stop]);

  /** Must be called directly from a tap. */
  const start = useCallback(
    (mode: "find" | "follow", lang: MassLang, anywhere: boolean) => {
      const src = source.current;
      const idx = index.current;
      if (!src || !idx) return;
      const { placed, currentId } = latest.current;
      const ids = placed.filter((p) => p.active).map((p) => p.item.id);
      session.current = new ListenSession(
        idx,
        ids,
        anywhere || !currentId ? { kind: "anywhere" } : { kind: "around", itemId: currentId },
      );
      setState((st) => ({ ...st, mode, phase: "starting", seconds: 0, heard: "", update: null, ask: null, error: null }));
      const promise = src.start(lang, {
        onFinal: (t) => {
          session.current?.addFinal(t);
          setState((st) => ({ ...st, heard: session.current?.recent() ?? "" }));
        },
        onPartial: (t) => {
          session.current?.setPartial(t);
          setState((st) => ({ ...st, heard: session.current?.recent() ?? "" }));
        },
        onState: (s, reason) => {
          if (s === "listening") setState((st) => ({ ...st, phase: st.phase === "starting" ? "listening" : st.phase }));
          if (s === "idle" && reason && reason !== "stopped") {
            clearTimers();
            speech.current = null;
            setState((st) => ({ ...st, phase: st.phase === "found" || st.phase === "unsure" ? st.phase : "idle", error: reason }));
          }
        },
      });
      promise.then(
        (sp) => {
          speech.current = sp;
          clearTimers();
          timers.current.push(window.setInterval(onTick, LISTEN_TICK_MS));
          timers.current.push(window.setInterval(() => setState((st) => ({ ...st, seconds: st.seconds + 1 })), 1000));
        },
        (e: Error) => setState((st) => ({ ...st, phase: "idle", error: e.message })),
      );
    },
    [onTick],
  );

  const switchToFollow = useCallback(() => setState((st) => ({ ...st, mode: "follow", ask: null })), []);
  const dismissAsk = useCallback(() => setState((st) => ({ ...st, ask: null })), []);
  const reset = useCallback(() => {
    void stop();
    setState((st) => ({ ...INITIAL, available: st.available }));
  }, [stop]);

  return { state, start, stop, switchToFollow, dismissAsk, reset };
}
