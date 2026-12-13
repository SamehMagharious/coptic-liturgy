/**
 * Downloads a model's parts once, checks each part's sha-256, and keeps them in Cache Storage
 * ("models-<id>-<version>") so later sessions — and offline use — read them from the device.
 * Runs in the worker or the page (needs fetch, caches, crypto.subtle).
 */
import type { AcousticModelId, ModelManifest } from "./manifest";

export const CACHE_PREFIX = "models-";

export interface LoadProgress {
  loaded: number;
  total: number;
  fromCache: boolean;
}

const cacheName = (m: Pick<ModelManifest, "id" | "version">) => `${CACHE_PREFIX}${m.id}-${m.version}`;

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  let s = "";
  for (const b of d) s += b.toString(16).padStart(2, "0");
  return s;
}

export async function fetchManifest(base: string, id: AcousticModelId): Promise<ModelManifest> {
  const r = await fetch(`${base}models/${id}/manifest.json`, { cache: "no-cache" }).catch(() => null);
  if (r?.ok) return (await r.json()) as ModelManifest;
  // offline: use the manifest kept with the cached parts
  const keys = (await caches.keys()).filter((k) => k.startsWith(`${CACHE_PREFIX}${id}-`));
  for (const k of keys) {
    const hit = await (await caches.open(k)).match("manifest.json");
    if (hit) return (await hit.json()) as ModelManifest;
  }
  throw new Error(`model ${id}: manifest unavailable`);
}

/** Fetch (or read from cache) and reassemble the model bytes. */
export async function loadModelBytes(
  base: string,
  m: ModelManifest,
  onProgress?: (p: LoadProgress) => void,
): Promise<Uint8Array> {
  const cache = await caches.open(cacheName(m));
  const out = new Uint8Array(m.bytes);
  let off = 0;
  let loaded = 0;
  let allCached = true;
  for (const p of m.parts) {
    const url = `${base}models/${m.id}/${p.file}`;
    let buf: ArrayBuffer | null = null;
    const hit = await cache.match(p.file);
    if (hit) {
      buf = await hit.arrayBuffer();
      if (buf.byteLength !== p.bytes) buf = null;
    }
    if (!buf) {
      allCached = false;
      buf = await fetchWithProgress(url, p.bytes, (n) => onProgress?.({ loaded: loaded + n, total: m.bytes, fromCache: false }));
      if ((await sha256Hex(buf)) !== p.sha256) throw new Error(`model ${m.id}: ${p.file} failed its checksum`);
      await cache.put(p.file, new Response(buf.slice(0), { headers: { "Content-Type": "application/octet-stream" } }));
    }
    out.set(new Uint8Array(buf), off);
    off += buf.byteLength;
    loaded += p.bytes;
    onProgress?.({ loaded, total: m.bytes, fromCache: allCached });
  }
  await cache.put("manifest.json", new Response(JSON.stringify(m), { headers: { "Content-Type": "application/json" } }));
  // drop older versions of this model
  for (const k of await caches.keys())
    if (k.startsWith(`${CACHE_PREFIX}${m.id}-`) && k !== cacheName(m)) await caches.delete(k);
  return out;
}

async function fetchWithProgress(url: string, expected: number, onBytes: (n: number) => void): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`download failed (${r.status}) for ${url}`);
  const reader = r.body.getReader();
  const buf = new Uint8Array(expected);
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (n + value.length > buf.length) throw new Error(`download larger than expected for ${url}`);
    buf.set(value, n);
    n += value.length;
    onBytes(n);
  }
  if (n !== expected) throw new Error(`download incomplete for ${url}`);
  return buf.buffer;
}

/** Is this model fully stored on the device? (for "Downloaded ✓" in the UI) */
export async function isModelCached(m: ModelManifest): Promise<boolean> {
  if (typeof caches === "undefined") return false;
  const cache = await caches.open(cacheName(m));
  for (const p of m.parts) if (!(await cache.match(p.file))) return false;
  return true;
}

export async function deleteModel(id: AcousticModelId): Promise<void> {
  for (const k of await caches.keys()) if (k.startsWith(`${CACHE_PREFIX}${id}-`)) await caches.delete(k);
}
