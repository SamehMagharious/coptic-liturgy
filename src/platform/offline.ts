/**
 * Offline support (web): a service worker caches the app and every recording that has
 * been played (public/sw.js). This module registers it and answers "is this recording
 * saved on the device?". Native apps (Capacitor) will bundle/download files instead.
 */
export const AUDIO_CACHE = "audio-v2"; // keep in sync with public/sw.js

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || import.meta.env.MODE === "single") return;
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  if (!/^https?:$/.test(location.protocol)) return; // capacitor://, file://, sandboxes
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {
      /* not allowed here (private mode, iframe sandbox): play online only */
    });
  });
}

const abs = (src: string) => new URL(src, document.baseURI).href;

export async function isSavedOffline(src: string): Promise<boolean> {
  try {
    if (typeof caches === "undefined") return false;
    const c = await caches.open(AUDIO_CACHE);
    return !!(await c.match(abs(src)));
  } catch {
    return false;
  }
}

/** Download a recording now (instead of waiting for it to finish playing once). */
export async function saveOffline(src: string): Promise<boolean> {
  try {
    if (typeof caches === "undefined") return false;
    const url = abs(src);
    const c = await caches.open(AUDIO_CACHE);
    if (await c.match(url)) return true;
    const r = await fetch(url);
    if (!r.ok) return false;
    await c.put(url, r);
    return true;
  } catch {
    return false;
  }
}

export const offlineSupported = () =>
  typeof caches !== "undefined" && typeof navigator !== "undefined" && "serviceWorker" in navigator;
