/**
 * Recordings repository: the manifest is lazy-loaded (its own chunk) so the reader's
 * first paint doesn't wait for it. Same pattern as content/repository.ts.
 */
import type { LiturgyId } from "../content/repository";
import { AudioManifest, type Recording, type Tone } from "./schema";

const loaders = {
  "st-basil": () => import("../../../content/audio/st-basil.json"),
} satisfies Record<LiturgyId, () => Promise<{ default: unknown }>>;

const cache = new Map<LiturgyId, Promise<AudioManifest>>();

export function loadAudioManifest(id: LiturgyId): Promise<AudioManifest> {
  let p = cache.get(id);
  if (!p) {
    p = loaders[id]().then((m) => AudioManifest.parse(m.default));
    cache.set(id, p);
  }
  return p;
}

/** Recordings of one item, in manifest order (the first is the default). */
export function recordingsFor(manifest: AudioManifest, itemId: string): Recording[] {
  return manifest.recordings.filter((r) => r.item === itemId);
}

/** Order to fall back through when the day's tune has no recording. */
export const toneFallback = (tone: Tone): Tone[] => (tone === "annual" ? ["annual"] : [tone, "annual"]);

export interface Pick {
  recording: Recording;
  /** The day's tune. */
  dayTone: Tone;
  /** True when the recording is in the day's tune (or the user chose it explicitly). */
  matched: boolean;
  /** True when the user chose this recording rather than the day's default. */
  chosen: boolean;
}

/**
 * Which recording to play: the user's explicit choice for this item (if any) →
 * the first recording in the day's tune → annual → the first recording.
 */
export function pickRecording(recordings: Recording[], dayTone: Tone, chosenId?: string | null): Pick | null {
  if (!recordings.length) return null;
  const chosen = chosenId ? recordings.find((r) => r.id === chosenId) : undefined;
  if (chosen) return { recording: chosen, dayTone, matched: true, chosen: true };
  for (const t of toneFallback(dayTone)) {
    const r = recordings.find((x) => x.tone === t);
    if (r) return { recording: r, dayTone, matched: t === dayTone, chosen: false };
  }
  return { recording: recordings[0]!, dayTone, matched: false, chosen: false };
}

/** Distinct tunes available for an item, in a fixed order. */
export const TONE_ORDER: readonly Tone[] = ["annual", "joyful", "kiahk", "lenten", "palm", "sorrowful"];
export function tonesOf(recordings: Recording[]): Tone[] {
  const have = new Set(recordings.map((r) => r.tone));
  return TONE_ORDER.filter((t) => have.has(t));
}
