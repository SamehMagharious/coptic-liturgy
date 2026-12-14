/**
 * Data the v2 engine needs, all built offline (tools/locate2/, docs/LOCATE2.md):
 * token text per acoustic model, expected durations per part, Fraction alternatives, chance-level offsets.
 */
export type ModelId = "fc-ar" | "en-small";
export type Field = "ar" | "cop" | "en";

/** content/locate/st-basil.<model>.tokens.json — token ids are CTC ids (+1; 0 = blank), base64 uint16 LE. */
export interface TokenText {
  model: ModelId;
  fields: Field[];
  main: "ar" | "en";
  items: Record<string, { w: number[]; t: string[][]; x?: string[] }>;
  alts: Record<string, { id: string; season: string; anyTime: boolean; t: string[] }[]>;
}

/** content/locate/durations.json — expected seconds per part, Arabic-paced and English-paced. */
export interface Durations {
  ar: Record<string, number>;
  en: Record<string, number>;
}

export function decodeTokens(b64: string): Uint16Array {
  if (!b64) return new Uint16Array(0);
  const bin = atob(b64);
  const out = new Uint16Array(bin.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
  return out;
}

const loaders = {
  "fc-ar": () => import("../../../content/locate/st-basil.fc-ar.tokens.json"),
  "en-small": () => import("../../../content/locate/st-basil.en-small.tokens.json"),
} satisfies Record<ModelId, () => Promise<{ default: unknown }>>;

/** Lazy-loaded (split out of the main bundle). */
export async function loadTokenText(model: ModelId): Promise<TokenText> {
  return (await loaders[model]()).default as TokenText;
}
export async function loadDurations(): Promise<Durations> {
  return (await import("../../../content/locate/durations.json")).default as unknown as Durations;
}
export async function loadOffsets(model: ModelId): Promise<Record<string, number>> {
  const all = (await import("../../../content/locate/offsets.json")).default as Record<string, Record<string, number>>;
  return all[model] ?? {};
}
/** content/locate/fractions.json — seasonal Fraction prayers (locate-only alternatives of the part "fraction"). */
export async function loadFractions(): Promise<{ season: string; anyTime: boolean; ar?: string; en?: string; copAr?: string }[]> {
  const d = (await import("../../../content/locate/fractions.json")).default as unknown as {
    fractions: { season: string; anyTime: boolean; ar?: string; en?: string; copAr?: string }[];
  };
  return d.fractions;
}
/** content/locate/ws-offsets.json — per-part chance level of the word-alignment score (word spotting). */
export async function loadWsOffsets(model: ModelId): Promise<Record<string, number>> {
  const all = (await import("../../../content/locate/ws-offsets.json")).default as unknown as Record<string, unknown>;
  return (all[model] as Record<string, number> | undefined) ?? {};
}
