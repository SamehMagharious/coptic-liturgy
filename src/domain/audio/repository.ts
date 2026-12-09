/**
 * Recordings repository: the manifest is lazy-loaded (its own chunk) so the reader's
 * first paint doesn't wait for it. Same pattern as content/repository.ts.
 */
import type { LiturgyId } from "../content/repository";
import { AudioManifest, type Recording } from "./schema";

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
