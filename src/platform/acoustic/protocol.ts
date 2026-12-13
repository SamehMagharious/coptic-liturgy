/** Messages between the page and the acoustic-model worker (worker.ts). */
import type { AcousticModelId } from "./manifest";
import type { LoadProgress } from "./loader";

export type ToWorker =
  | { type: "init"; base: string; id: AcousticModelId }
  | { type: "run"; req: number; pcm: Float32Array };

export type FromWorker =
  | { type: "progress"; progress: LoadProgress }
  | { type: "ready"; fps: number; vocabSize: number; tokens: string[]; fromCache: boolean; loadMs: number }
  | { type: "result"; req: number; lp: Float32Array; T: number; ms: number }
  | { type: "error"; req?: number; message: string };
