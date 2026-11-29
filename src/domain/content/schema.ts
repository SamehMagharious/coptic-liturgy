/**
 * Content schema for liturgy files in /content/liturgies/*.json.
 * The zod schema is the single source of truth; TypeScript types are inferred from it.
 * `npm test` validates every content file against it.
 */
import { z } from "zod";

export const LocalizedText = z.object({
  ar: z.string().min(1),
  en: z.string().optional(),
});

/** All listed conditions must hold (AND between all / any / none). */
export const Condition = z
  .object({
    all: z.array(z.string()).optional(), // every tag present
    any: z.array(z.string()).optional(), // at least one tag present
    none: z.array(z.string()).optional(), // no tag present
    label: LocalizedText, // human description, shown as a badge
  })
  .refine((c) => c.all || c.any || c.none, "a condition needs all, any or none");

export const Role = z.enum(["priest", "deacon", "people", "reader"]);

export const TextBlock = z.object({
  id: z.string(),
  type: z.literal("text"),
  role: Role,
  ar: z.string().min(1), // Arabic
  copAr: z.string().min(1), // Coptic / Greek written in Arabic letters (قبطي معرب)
  en: z.string().optional(),
  cop: z.string().optional(), // Coptic script (Unicode) — reserved for future content
  when: Condition.optional(),
});

export const RubricBlock = z.object({
  id: z.string(),
  type: z.literal("rubric"),
  ar: z.string().min(1),
  en: z.string().optional(),
  inaudible: z.boolean().optional(), // text of a prayer the priest says silently
  when: Condition.optional(),
});

export const Block = z.discriminatedUnion("type", [TextBlock, RubricBlock]);

export const Item = z.object({
  id: z.string(),
  title: LocalizedText,
  kind: z.enum(["hymn", "response", "prayer", "reading", "litany"]),
  when: Condition.optional(),
  optional: z.boolean().optional(),
  notes: z.array(LocalizedText).optional(),
  sources: z.array(z.string()).optional(),
  blocks: z.array(Block).min(1),
});

export const Section = z.object({
  id: z.string(),
  title: LocalizedText,
  items: z.array(Item).min(1),
});

export const Liturgy = z.object({
  $schema: z.string().optional(),
  id: z.string(),
  version: z.number().int(),
  title: LocalizedText,
  sources: z.record(z.string(), z.string()).optional(),
  sections: z.array(Section).min(1),
});

export type LocalizedText = z.infer<typeof LocalizedText>;
export type Condition = z.infer<typeof Condition>;
export type Role = z.infer<typeof Role>;
export type TextBlock = z.infer<typeof TextBlock>;
export type RubricBlock = z.infer<typeof RubricBlock>;
export type Block = z.infer<typeof Block>;
export type Item = z.infer<typeof Item>;
export type Section = z.infer<typeof Section>;
export type Liturgy = z.infer<typeof Liturgy>;
