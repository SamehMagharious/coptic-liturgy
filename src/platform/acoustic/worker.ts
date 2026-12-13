/**
 * Web Worker: downloads/caches one acoustic model, runs it with ONNX Runtime Web (WebAssembly, single thread —
 * GitHub Pages cannot send the COOP/COEP headers that multi-threading needs) and returns CTC log-probs.
 * Loaded lazily by index.ts, so onnxruntime-web and its .wasm never touch the main bundle.
 */
import * as ort from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import { FeatureExtractor, type FeatureTables } from "./features";
import { fetchManifest, loadModelBytes } from "./loader";
import type { ModelManifest } from "./manifest";
import type { FromWorker, ToWorker } from "./protocol";

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href };

const ctx = self as unknown as {
  postMessage(m: FromWorker, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
};

let session: ort.InferenceSession | null = null;
let manifest: ModelManifest | null = null;
let fx: FeatureExtractor | null = null;
let queue: Promise<void> = Promise.resolve();

async function init(base: string, id: ModelManifest["id"]) {
  const t0 = performance.now();
  manifest = await fetchManifest(base, id);
  const tables = (await (await fetch(`${base}models/features.json`)).json()) as FeatureTables;
  fx = new FeatureExtractor(tables);
  let fromCache = true;
  let bytes: Uint8Array | null = await loadModelBytes(base, manifest, (p) => {
    fromCache = p.fromCache;
    ctx.postMessage({ type: "progress", progress: p });
  });
  session = await ort.InferenceSession.create(bytes, {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
    // phones have little memory: no arena / memory-pattern pre-allocation (measured in docs/LOCATE2.md)
    enableCpuMemArena: false,
    enableMemPattern: false,
  });
  bytes = null; // let the copy go; the session keeps its own
  ctx.postMessage({
    type: "ready",
    fps: manifest.fps,
    vocabSize: manifest.vocabSize,
    tokens: manifest.tokens,
    fromCache,
    loadMs: performance.now() - t0,
  });
}

async function run(req: number, pcm: Float32Array) {
  if (!session || !manifest || !fx) throw new Error("model not ready");
  const t0 = performance.now();
  const f = fx.compute(pcm);
  const feeds: Record<string, ort.Tensor> = {
    [manifest.input.features]: new ort.Tensor("float32", f.data, [1, f.nMels, f.frames]),
    [manifest.input.length]: new ort.Tensor("int64", BigInt64Array.from([BigInt(f.frames)]), [1]),
  };
  const out = await session.run(feeds);
  const t = out[manifest.output]!;
  const [, T, V] = t.dims as number[];
  // copy into our own buffer so it can be transferred
  const lp = new Float32Array((t.data as Float32Array).subarray(0, T! * V!));
  for (const v of Object.values(out)) v.dispose?.();
  ctx.postMessage({ type: "result", req, lp, T: T!, ms: performance.now() - t0 }, [lp.buffer]);
}

ctx.onmessage = (e) => {
  const m = e.data;
  queue = queue
    .then(() => (m.type === "init" ? init(m.base, m.id) : run(m.req, m.pcm)))
    .catch((err: unknown) =>
      ctx.postMessage({ type: "error", req: m.type === "run" ? m.req : undefined, message: String((err as Error)?.message ?? err) }),
    );
};
