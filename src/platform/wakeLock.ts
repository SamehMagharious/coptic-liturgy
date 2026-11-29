/** Keeps the screen on while following the liturgy (Screen Wake Lock API). */
type Sentinel = { release(): Promise<void> };

let sentinel: Sentinel | null = null;
let wanted = false;

async function acquire() {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<Sentinel> } };
    if (!nav.wakeLock) return false;
    sentinel = await nav.wakeLock.request("screen");
    return true;
  } catch {
    return false;
  }
}

export function isWakeLockSupported() {
  return typeof navigator !== "undefined" && "wakeLock" in navigator;
}

export async function setKeepAwake(on: boolean) {
  wanted = on;
  if (on) return acquire();
  await sentinel?.release().catch(() => undefined);
  sentinel = null;
  return true;
}

// The browser drops the lock when the page is hidden; take it back on return.
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (wanted && document.visibilityState === "visible") void acquire();
  });
}
