// Dev-only benchmark page for the in-browser acoustic models (not part of the app build).
// Driven by tools/locate2/bench_browser.py (Playwright).
import { loadAcousticModel, argmaxRows, deleteModel, type AcousticModelId } from "../../../src/platform/acoustic";

declare global {
  interface Window {
    bench: (id: AcousticModelId, clipUrl: string, refUrl?: string) => Promise<unknown>;
    benchDispose: () => void;
  }
}

window.bench = async (id, clipUrl, refUrl) => {
  const base = new URL("/", location.href).href;
  const res: Record<string, unknown> = { id };
  await deleteModel(id);
  let t0 = performance.now();
  let m = await loadAcousticModel(id, { base });
  res.coldLoadMs = Math.round(performance.now() - t0);
  m.dispose();
  t0 = performance.now();
  m = await loadAcousticModel(id, { base });
  res.cachedLoadMs = Math.round(performance.now() - t0);
  res.fromCache = m.fromCache;
  const raw = new Int16Array(await (await fetch(clipUrl)).arrayBuffer());
  const pcm = Float32Array.from(raw, (v) => v / 32768);
  // 20 s window (the lab's window), 3 runs
  const runs20: number[] = [];
  let last: { lp: Float32Array; T: number } | null = null;
  for (let i = 0; i < 3; i++) {
    const r = await m.logProbs(pcm.subarray(0, 20 * 16000));
    runs20.push(Math.round(r.ms));
    last = r;
  }
  res.ms20 = runs20;
  res.rtf20 = +(Math.min(...runs20) / 20000).toFixed(4);
  // the lab's (and the app's) update: 8 s of audio (3 s left context + 5 s new) every 5 s
  const runs8: number[] = [];
  for (let i = 0; i < 3; i++) runs8.push(Math.round((await m.logProbs(pcm.subarray(0, 8 * 16000))).ms));
  res.ms8 = runs8;
  res.updateLoad = +(Math.min(...runs8) / 5000).toFixed(3); // compute time per 5 s of new audio
  // 10 s window
  const r10 = await m.logProbs(pcm.subarray(0, 10 * 16000));
  res.ms10 = Math.round(r10.ms);
  res.T20 = last!.T;
  const ids = argmaxRows(last!.lp, last!.T, m.vocabSize);
  res.text = m.decode(ids).slice(0, 120);
  if (refUrl) {
    const ref = new Float32Array(await (await fetch(refUrl)).arrayBuffer());
    const rid = argmaxRows(ref, last!.T, m.vocabSize);
    let agree = 0;
    let maxp = 0;
    for (let t = 0; t < last!.T; t++) agree += ids[t] === rid[t] ? 1 : 0;
    for (let i = 0; i < ref.length; i++) maxp = Math.max(maxp, Math.abs(Math.exp(last!.lp[i]!) - Math.exp(ref[i]!)));
    res.argmaxAgree = +(agree / last!.T).toFixed(3);
    res.maxDp = +maxp.toFixed(4);
  }
  // keep the model alive so the driver can sample memory; benchDispose() frees it
  window.benchDispose = () => m.dispose();
  return res;
};
document.getElementById("out")!.textContent = "ready";
