import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fixture from "./__fixtures__/features.json";
import { FeatureExtractor, type FeatureTables } from "./features";
import { MODEL_BYTES, MODEL_IDS, argmaxRows, decodeIds, type ModelManifest } from "./manifest";

const root = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root));
const tables = JSON.parse(read("public/models/features.json").toString()) as FeatureTables;
const manifest = (id: string) => JSON.parse(read(`public/models/${id}/manifest.json`).toString()) as ModelManifest;
const b64 = (s: string) => Buffer.from(s, "base64");

describe("acoustic features", () => {
  it("match the lab's numpy features (fc.py) on a 0.75 s church clip", () => {
    const raw = b64(fixture.pcm_int16_b64);
    const i16 = new Int16Array(raw.buffer, raw.byteOffset, raw.byteLength / 2);
    const pcm = Float32Array.from(i16, (v) => v / 32768);
    const f = new FeatureExtractor(tables).compute(pcm);
    const [nm, n] = fixture.features_shape as [number, number];
    expect([f.nMels, f.frames]).toEqual([nm, n]);
    const eb = b64(fixture.features_f32_b64);
    const expected = new Float32Array(eb.buffer, eb.byteOffset, eb.byteLength / 4);
    let maxd = 0;
    for (let i = 0; i < expected.length; i++) maxd = Math.max(maxd, Math.abs(f.data[i]! - expected[i]!));
    expect(maxd).toBeLessThan(1e-3);
  });

  it("produce one frame per 10 ms (+1)", () => {
    const f = new FeatureExtractor(tables).compute(new Float32Array(16000));
    expect(f.frames).toBe(101);
    expect(f.data.every(Number.isFinite)).toBe(true);
  });
});

describe("model manifests", () => {
  for (const id of MODEL_IDS) {
    it(`${id}: parts exist, ≤ 45 MB each, and add up`, () => {
      const m = manifest(id);
      expect(m.id).toBe(id);
      expect(m.bytes).toBe(MODEL_BYTES[id]);
      let sum = 0;
      for (const p of m.parts) {
        expect(p.bytes).toBeLessThanOrEqual(45 * 1024 * 1024);
        const path = new URL(`public/models/${id}/${p.file}`, root);
        expect(existsSync(path)).toBe(true);
        sum += p.bytes;
      }
      expect(sum).toBe(m.bytes);
      expect(m.blank).toBe(0);
      expect(m.tokens.length).toBe(m.vocabSize - 1);
    });
  }
});

describe("greedy decode", () => {
  it("collapses repeats, drops blanks, joins pieces", () => {
    expect(decodeIds(["▁ab", "c", "▁d"], [0, 1, 1, 0, 2, 2, 0, 0, 3, 1])).toBe("abc d ab");
  });
  it("argmax per row", () => {
    expect(Array.from(argmaxRows(new Float32Array([0, 2, 1, 5, 0, 0]), 2, 3))).toEqual([1, 0]);
  });
});

// Full model parity: run the real ONNX model through onnxruntime-web (WASM, in Node) with TS features and
// compare with the lab path. Heavy (loads 133 MB), so opt-in: MODEL_PARITY=1 npx vitest run acoustic
const labRef = "/tmp/fc_ar_lp20.npy";
describe.skipIf(!process.env.MODEL_PARITY || !existsSync(labRef))("fc-ar log-probs vs lab (opt-in)", () => {
  it("TS features + onnxruntime-web match the lab (probabilities, argmax)", async () => {
    const ort = await import("onnxruntime-web");
    ort.env.wasm.numThreads = 1;
    const npy = (p: string) => {
      const b = readFileSync(p);
      const hl = b.readUInt16LE(8);
      const header = b.subarray(10, 10 + hl).toString();
      const shape = /\(([^)]*)\)/.exec(header)![1]!.split(",").filter((s) => s.trim()).map(Number);
      const data = b.subarray(10 + hl);
      const arr = header.includes("<i2")
        ? new Int16Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
        : new Float32Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
      return { shape, arr };
    };
    const clip = npy("/tmp/clip20.npy").arr as Int16Array;
    const ref = npy(labRef);
    const m = manifest("fc-ar");
    const bytes = Buffer.concat(m.parts.map((p) => read(`public/models/fc-ar/${p.file}`)));
    const s = await ort.InferenceSession.create(new Uint8Array(bytes));
    const f = new FeatureExtractor(tables).compute(Float32Array.from(clip, (v) => v / 32768));
    const out = await s.run({
      audio_signal: new ort.Tensor("float32", f.data, [1, f.nMels, f.frames]),
      length: new ort.Tensor("int64", BigInt64Array.from([BigInt(f.frames)]), [1]),
    });
    const t = out.logprobs!;
    const [, T, V] = t.dims as number[];
    expect(T).toBe(ref.shape[0]);
    const lp = t.data as Float32Array;
      // int8 kernels differ between ORT builds: compare probabilities, and log-probs where the token is plausible.
    let maxd = 0;
    let maxp = 0;
    for (let i = 0; i < T! * V!; i++) {
      maxp = Math.max(maxp, Math.abs(Math.exp(lp[i]!) - Math.exp(ref.arr[i]!)));
      if (ref.arr[i]! > -10) maxd = Math.max(maxd, Math.abs(lp[i]! - ref.arr[i]!));
    }
    const a = argmaxRows(lp, T!, V!);
    const b = argmaxRows(ref.arr as Float32Array, T!, V!);
    let agree = 0;
    for (let i = 0; i < T!; i++) agree += a[i] === b[i] ? 1 : 0;
    console.log(`fc-ar parity: max|Δp| ${maxp.toFixed(4)}, max|Δlog p| (p > e^-10) ${maxd.toFixed(3)}, argmax agree ${(agree / T!).toFixed(3)}`);
    expect(agree / T!).toBeGreaterThan(0.97);
    // measured: features match to 1e-4; the remaining gap is int8 kernel rounding (ORT-web WASM vs ORT CPU)
    expect(maxp).toBeLessThan(0.25);
  }, 300_000);
});
