/**
 * "Find my place": locate the part of the liturgy being prayed from recognized speech.
 * Pure domain code (no browser APIs). See tools/audio-locate/README.md for the experiments
 * behind the design and the parameter values.
 */
export { buildLocateIndex, scoreHeard } from "./match";
export type { LocateIndex } from "./match";
export { cleanHeard } from "./text";
export { Belief } from "./belief";
export type { BeliefOptions } from "./belief";

/** One belief update per this much listening (the experiments used 20-second clips). */
export const LISTEN_TICK_MS = 20000;
/** Show an answer once this much probability sits on one part and its neighbours. */
export const CONFIDENT = 0.7;

const extras = {
  "st-basil": () => import("../../../content/locate/st-basil.en.json"),
} satisfies Record<string, () => Promise<{ default: unknown }>>;

/** English lines per part, used only for matching (fills parts whose blocks lack English). */
export async function loadLocateExtras(id: "st-basil"): Promise<Record<string, string[]>> {
  const m = await extras[id]();
  return m.default as Record<string, string[]>;
}
export { ListenSession, followDecision, CONFIDENT_MASS, MAX_FIND_TICKS } from "./session";
export type { SessionUpdate, StartFrom } from "./session";
