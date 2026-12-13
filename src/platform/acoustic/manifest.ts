/** Shape of public/models/<id>/manifest.json, written by tools/locate2/build_models.py. */
export type AcousticModelId = "fc-ar" | "en-small";

export interface ModelPart {
  file: string;
  bytes: number;
  sha256: string;
}

export interface ModelManifest {
  id: AcousticModelId;
  /** first 12 hex chars of the whole model's sha-256; part of the cache key */
  version: string;
  bytes: number;
  parts: ModelPart[];
  /** output frames per second */
  fps: number;
  /** output columns, blank included (= 1025) */
  vocabSize: number;
  /** blank column (always 0); BPE piece k is column k + 1 */
  blank: 0;
  input: { features: string; length: string };
  output: string;
  /** BPE piece strings, index k = column k + 1 ("▁" marks a word start) */
  tokens: string[];
}

export const MODEL_IDS: readonly AcousticModelId[] = ["fc-ar", "en-small"];

/** Download size in bytes, for the UI before anything is fetched (kept in sync by a test). */
export const MODEL_BYTES: Record<AcousticModelId, number> = { "fc-ar": 133_217_047, "en-small": 46_428_100 };

/** Greedy CTC decode: collapse repeats, drop blanks, join pieces. `ids` are column indices (blank = 0). */
export function decodeIds(tokens: readonly string[], ids: ArrayLike<number>): string {
  let out = "";
  let prev = 0;
  for (let i = 0; i < ids.length; i++) {
    const k = ids[i]!;
    if (k !== prev && k !== 0) out += tokens[k - 1] ?? "";
    prev = k;
  }
  return out.replace(/▁/g, " ").replace(/\s+/g, " ").trim();
}

/** Column index of the best token per frame. */
export function argmaxRows(lp: Float32Array, T: number, V: number): Int32Array {
  const out = new Int32Array(T);
  for (let t = 0; t < T; t++) {
    let best = 0;
    let bv = -Infinity;
    const o = t * V;
    for (let v = 0; v < V; v++) {
      const x = lp[o + v]!;
      if (x > bv) {
        bv = x;
        best = v;
      }
    }
    out[t] = best;
  }
  return out;
}
