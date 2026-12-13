/**
 * App settings + a minimal external store (no state library needed at this size).
 * Components subscribe with useSettings(); writes persist automatically.
 */
import { useSyncExternalStore } from "react";
import { KeyValueStore, readJson, webStore } from "../platform/storage";

export type UiLang = "en" | "ar";
export type Layout = "side" | "stack";
export type Theme = "system" | "light" | "dark";
export type RubricMode = "collapsed" | "shown" | "hidden";
export type ConditionalMode = "today" | "all";

export interface Settings {
  uiLang: UiLang;
  showArabic: boolean;
  showCopAr: boolean;
  showEnglish: boolean;
  copArFirst: boolean; // which column comes first (on the right, in RTL)
  layout: Layout;
  fontScale: number;
  theme: Theme;
  rubrics: RubricMode;
  focusPeople: boolean; // fold the priest's and deacon's long prayers
  conditionalMode: ConditionalMode;
  dateOverride: string | null; // ISO date; null = today
  bishop: boolean;
  monastery: boolean;
  keepAwake: boolean;
  massLang: "ar" | "en"; // language the Mass is prayed in, for listening
  listenEngine: "standard" | "beta"; // Find my place: Safari speech (standard) or on-device model (beta)
}

export const DEFAULT_SETTINGS: Settings = {
  uiLang: "en",
  showArabic: true,
  showCopAr: true,
  showEnglish: false,
  copArFirst: false,
  layout: "side",
  fontScale: 1,
  theme: "system",
  rubrics: "collapsed",
  focusPeople: false,
  conditionalMode: "today",
  dateOverride: null,
  bishop: false,
  monastery: false,
  keepAwake: true,
  massLang: "ar",
  listenEngine: "standard",
};

const KEY = "coptic-liturgy:settings:v1";

export function createSettingsStore(storage: KeyValueStore) {
  let state: Settings = readJson(storage, KEY, DEFAULT_SETTINGS);
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    update(patch: Partial<Settings>) {
      state = { ...state, ...patch };
      storage.set(KEY, JSON.stringify(state));
      listeners.forEach((l) => l());
    },
    reset() {
      this.update(DEFAULT_SETTINGS);
    },
  };
}

export const settingsStore = createSettingsStore(webStore);

export function useSettings(): Settings {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.get, settingsStore.get);
}

/** Small persisted value (e.g. reading position). */
export function persisted<T>(key: string, fallback: T) {
  const k = `coptic-liturgy:${key}`;
  return {
    load(): T {
      const raw = webStore.get(k);
      if (raw == null) return fallback;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return fallback;
      }
    },
    save(v: T) {
      webStore.set(k, JSON.stringify(v));
    },
  };
}
