/* Service worker: offline app + recordings.
 * - audio/*: cache-first. First play streams from the network (range requests pass
 *   through) while the whole file is fetched once in the background and cached; later
 *   plays are served from the cache, with Range requests answered as 206 slices
 *   (iOS Safari only plays media that way).
 * - page navigations: network-first, cached copy when offline.
 * - other same-origin files (hashed JS/CSS, fonts): stale-while-revalidate.
 */
const AUDIO = "audio-v2"; // keep in sync with src/platform/offline.ts
const SHELL = "shell-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k !== AUDIO && k !== SHELL && !k.startsWith("models-")) await caches.delete(k); // models-*: Find-my-place v2, managed by the app
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes("/models/")) return; // large model parts: cached by src/platform/acoustic/loader.ts
  if (url.pathname.includes("/audio/")) e.respondWith(audio(req, url));
  else if (req.mode === "navigate") e.respondWith(networkFirst(req));
  else e.respondWith(staleWhileRevalidate(req, e));
});

const inflight = new Map();
function cacheWhole(key) {
  if (!inflight.has(key)) {
    const p = (async () => {
      try {
        const r = await fetch(key);
        if (r.ok && r.status === 200) await (await caches.open(AUDIO)).put(key, r);
      } catch {
        /* offline: try again next time */
      } finally {
        inflight.delete(key);
      }
    })();
    inflight.set(key, p);
  }
  return inflight.get(key);
}

async function audio(req, url) {
  const key = url.origin + url.pathname;
  const cached = await (await caches.open(AUDIO)).match(key);
  if (!cached) {
    cacheWhole(key);
    return fetch(req);
  }
  const range = req.headers.get("range");
  if (!range) return cached;
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  const buf = await cached.arrayBuffer();
  const size = buf.byteLength;
  let start = m && m[1] ? Number(m[1]) : 0;
  let end = m && m[2] ? Number(m[2]) : size - 1;
  if (m && !m[1] && m[2]) {
    start = Math.max(0, size - Number(m[2])); // suffix range: last N bytes
    end = size - 1;
  }
  end = Math.min(end, size - 1);
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      "Content-Type": cached.headers.get("Content-Type") || "audio/mp4",
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
    },
  });
}

async function networkFirst(req) {
  const c = await caches.open(SHELL);
  try {
    const r = await fetch(req);
    if (r.ok) c.put(req, r.clone());
    return r;
  } catch {
    return (await c.match(req)) || (await c.match("./")) || (await c.match("./index.html")) || Response.error();
  }
}

async function staleWhileRevalidate(req, e) {
  const c = await caches.open(SHELL);
  const hit = await c.match(req);
  const net = fetch(req)
    .then((r) => {
      if (r.ok && r.status === 200) c.put(req, r.clone());
      return r;
    })
    .catch(() => null);
  if (hit) {
    e.waitUntil(net);
    return hit;
  }
  return (await net) || Response.error();
}
