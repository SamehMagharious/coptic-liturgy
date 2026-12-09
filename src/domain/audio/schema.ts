/**
 * Recordings manifest: content/audio/<liturgy>.json.
 * A recording plays one item; cues say when each Coptic line (see lines.ts) starts.
 */
import { z } from "zod";

export const Cue = z.object({
  t: z.number().nonnegative(), // seconds from the start of the recording
  block: z.string(), // TextBlock id within the item
  line: z.number().int().nonnegative(), // index into splitLines(block.copAr), or splitLines(block.ar) for lang "ar"
  lang: z.enum(["cop", "ar"]).optional(), // which text is being sung (default "cop"); cantors often repeat a hymn in Arabic
});

/** The melody ("tune") a hymn is chanted in; depends on the day (see calendar/tone.ts). */
export const Tone = z.enum(["annual", "joyful", "kiahk", "lenten", "palm", "sorrowful"]);

export const Recording = z.object({
  id: z.string(), // "<item>.<cantor>"
  item: z.string(), // Item id
  cantor: z.string(), // key into cantors
  tone: Tone.default("annual"), // which tune this recording is in
  src: z.string(), // path relative to the app root, e.g. "audio/st-basil/tai-shori.ayad.mp3"
  origin: z.string().url().optional(), // where the original came from
  duration: z.number().positive(), // seconds
  bytes: z.number().int().positive().optional(),
  cuesSource: z.enum(["auto", "manual"]),
  cues: z.array(Cue), // sorted by t; may be empty (then: no highlight)
});

export const AudioManifest = z.object({
  liturgy: z.string(),
  cantors: z.record(z.string(), z.object({ ar: z.string(), en: z.string() })),
  credit: z.object({ ar: z.string(), en: z.string() }),
  recordings: z.array(Recording),
});

export type Tone = z.infer<typeof Tone>;
export type Cue = z.infer<typeof Cue>;
export type Recording = z.infer<typeof Recording>;
export type AudioManifest = z.infer<typeof AudioManifest>;
