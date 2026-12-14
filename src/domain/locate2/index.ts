/**
 * "Find my place" engine v2 (beta): follows the known text by sound. Pure domain code; the acoustic model lives in
 * src/platform/acoustic. Design and lab results: docs/LOCATE2.md.
 */
export { Locator2, PARAMS, median } from "./locator";
export type { Locator2Options, Locator2Params, LocateState, Candidate, WordStats } from "./locator";
export { buildWordText, buildWordLexicon, normWord, normWords, WordSpotter, WS_PARAMS } from "./words";
export type { WordText, WordLexicon } from "./words";
export { spot } from "./spot";
export { buildLayout, roundHalfEven } from "./layout";
export type { Layout } from "./layout";
export { PosTracker } from "./tracker";
export { scoreHeardWeak } from "./text";
export { fractionSeasonsFor } from "./seasons";
export { decodeTokens, loadTokenText, loadDurations, loadOffsets, loadFractions, loadWsOffsets } from "./data";
export type { ModelId, TokenText, Durations, Field } from "./data";

/** Mass language → acoustic model. */
export const MODEL_FOR_LANG = { ar: "fc-ar", en: "en-small" } as const;
