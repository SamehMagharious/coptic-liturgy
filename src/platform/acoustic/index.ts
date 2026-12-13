/**
 * On-device acoustic models for Find-my-place v2 (see docs/LOCATE2.md).
 * `loadAcousticModel` starts a worker, downloads (or reads from Cache Storage) the model, and resolves to an
 * AcousticModel. Everything heavy — onnxruntime-web, its .wasm, the model — lives in the worker.
 */
import { decodeIds, type AcousticModelId } from "./manifest";
import type { LoadProgress } from "./loader";
import type { FromWorker, ToWorker } from "./protocol";

export { MODEL_BYTES, MODEL_IDS, decodeIds, argmaxRows } from "./manifest";
export type { AcousticModelId } from "./manifest";
export { isModelCached, deleteModel, fetchManifest } from "./loader";
export type { LoadProgress } from "./loader";

export interface AcousticModel {
  id: AcousticModelId;
  fps: number;
  /** output columns, blank (column 0) included */
  vocabSize: number;
  /** true when the model came entirely from the device cache */
  fromCache: boolean;
  /** 16 kHz mono PCM → natural-log CTC posteriors, row-major [T × vocabSize], blank = column 0 */
  logProbs(pcm: Float32Array): Promise<{ lp: Float32Array; T: number; ms: number }>;
  /** greedy CTC decode of column ids (blank = 0) to text */
  decode(ids: ArrayLike<number>): string;
  dispose(): void;
}

/** Can this browser run the beta engine at all? */
export function acousticSupported(): boolean {
  return (
    typeof Worker !== "undefined" &&
    typeof WebAssembly !== "undefined" &&
    typeof caches !== "undefined" &&
    typeof crypto !== "undefined" &&
    !!crypto.subtle
  );
}

export function loadAcousticModel(
  id: AcousticModelId,
  opts: { base?: string; onProgress?: (p: LoadProgress) => void } = {},
): Promise<AcousticModel> {
  const base = opts.base ?? new URL(import.meta.env.BASE_URL, document.baseURI).href;
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const post = (m: ToWorker, t?: Transferable[]) => worker.postMessage(m, t ?? []);
  const pending = new Map<number, { resolve: (r: { lp: Float32Array; T: number; ms: number }) => void; reject: (e: Error) => void }>();
  let nextReq = 1;

  return new Promise<AcousticModel>((resolve, reject) => {
    let ready = false;
    worker.onerror = (e) => {
      const err = new Error(e.message || "acoustic worker failed");
      if (!ready) reject(err);
      for (const p of pending.values()) p.reject(err);
      pending.clear();
    };
    worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.type === "progress") opts.onProgress?.(m.progress);
      else if (m.type === "error") {
        const err = new Error(m.message);
        if (m.req !== undefined) {
          pending.get(m.req)?.reject(err);
          pending.delete(m.req);
        } else if (!ready) {
          worker.terminate();
          reject(err);
        }
      } else if (m.type === "result") {
        pending.get(m.req)?.resolve({ lp: m.lp, T: m.T, ms: m.ms });
        pending.delete(m.req);
      } else if (m.type === "ready") {
        ready = true;
        const tokens = m.tokens;
        resolve({
          id,
          fps: m.fps,
          vocabSize: m.vocabSize,
          fromCache: m.fromCache,
          logProbs(pcm) {
            const req = nextReq++;
            return new Promise((res, rej) => {
              pending.set(req, { resolve: res, reject: rej });
              const copy = new Float32Array(pcm); // transfer a copy; the caller keeps its buffer
              post({ type: "run", req, pcm: copy }, [copy.buffer]);
            });
          },
          decode: (ids) => decodeIds(tokens, ids),
          dispose: () => {
            worker.terminate();
            for (const p of pending.values()) p.reject(new Error("model disposed"));
            pending.clear();
          },
        });
      }
    };
    post({ type: "init", base, id });
  });
}
