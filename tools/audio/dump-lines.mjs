// Usage: node tools/audio/dump-lines.mjs [liturgy=st-basil] > lines.json
// Prints { itemId: [{ block, lines: [...] }] } using the app's own line splitter.
import { readFileSync } from "node:fs";
import { splitLines } from "../../src/domain/audio/lines.ts";
const id = process.argv[2] ?? "st-basil";
const lit = JSON.parse(readFileSync(new URL(`../../content/liturgies/${id}.json`, import.meta.url)));
const out = {};
for (const s of lit.sections)
  for (const it of s.items)
    out[it.id] = it.blocks.filter((b) => b.type === "text").map((b) => ({ block: b.id, lines: splitLines(b.copAr) }));
process.stdout.write(JSON.stringify(out, null, 1));
