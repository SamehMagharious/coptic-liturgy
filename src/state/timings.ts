/**
 * The user's own line timings (from tap-along), per recording, kept on the device.
 * They override the manifest's automatic timings until reset.
 */
import { useSyncExternalStore } from "react";
import type { Cue } from "../domain/audio/schema";
import { KeyValueStore, webStore } from "../platform/storage";

const KEY = "coptic-liturgy:timings:v1";

export interface SavedTimings {
  cues: Cue[];
  updated: string; // ISO time
}

export function createTimingsStore(storage: KeyValueStore) {
  let state: Record<string, SavedTimings> = (() => {
    try {
      return JSON.parse(storage.get(KEY) ?? "{}") as Record<string, SavedTimings>;
    } catch {
      return {};
    }
  })();
  const listeners = new Set<() => void>();
  const write = (next: Record<string, SavedTimings>) => {
    state = next;
    storage.set(KEY, JSON.stringify(state));
    listeners.forEach((l) => l());
  };
  return {
    all: () => state,
    get: (recordingId: string): SavedTimings | null => state[recordingId] ?? null,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    save(recordingId: string, cues: Cue[]) {
      write({ ...state, [recordingId]: { cues, updated: new Date().toISOString() } });
    },
    reset(recordingId: string) {
      const { [recordingId]: _, ...rest } = state;
      write(rest);
    },
  };
}

export const timingsStore = createTimingsStore(webStore);

export function useSavedTimings(recordingId: string | null): SavedTimings | null {
  const all = useSyncExternalStore(timingsStore.subscribe, timingsStore.all, timingsStore.all);
  return recordingId ? (all[recordingId] ?? null) : null;
}

/** JSON to contribute back to content/audio (cues for one recording). */
export function exportTimings(recordingId: string, cues: Cue[]): string {
  return JSON.stringify({ recording: recordingId, cuesSource: "manual", cues }, null, 1);
}
