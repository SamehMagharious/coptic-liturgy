/**
 * Cue logic for line-by-line highlighting. Pure; times in seconds.
 */
import type { Item } from "../content/schema";
import { splitLines } from "./lines";
import type { Cue } from "./schema";

export type CueLang = "cop" | "ar";

export interface LineRef {
  block: string;
  line: number;
  /** Which column: Coptic (default) or Arabic. */
  lang?: CueLang;
}

export const langOf = (r: { lang?: CueLang }): CueLang => r.lang ?? "cop";
/** DOM key of a line span: "<block>#<line>" for Coptic, "<block>#ar#<line>" for Arabic. */
export const lineKey = (r: LineRef) => (langOf(r) === "ar" ? `${r.block}#ar#${r.line}` : `${r.block}#${r.line}`);

export interface ItemLine extends LineRef {
  text: string;
}

/** Every Coptic line of an item, in reading order. */
export function itemLines(item: Item): ItemLine[] {
  const out: ItemLine[] = [];
  for (const b of item.blocks) {
    if (b.type !== "text") continue;
    splitLines(b.copAr).forEach((text, line) => out.push({ block: b.id, line, text }));
  }
  return out;
}

export const sameLine = (a: LineRef | null | undefined, b: LineRef | null | undefined) =>
  !!a && !!b && a.block === b.block && a.line === b.line && langOf(a) === langOf(b);

/** Index of the last cue starting at or before t (cues sorted by t), or -1. */
export function cueIndexAt(cues: readonly Cue[], t: number): number {
  let lo = 0;
  let hi = cues.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid]!.t <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** The line being sung at time t, or null before the first cue. */
export function cueAt(cues: readonly Cue[], t: number): Cue | null {
  const i = cueIndexAt(cues, t);
  return i < 0 ? null : cues[i]!;
}

/** Start time of a line (first cue for it), or null if it has no cue. */
export function timeOfLine(cues: readonly Cue[], ref: LineRef): number | null {
  const c = cues.find((c) => sameLine(c, ref));
  return c ? c.t : null;
}

export function sortCues(cues: readonly Cue[]): Cue[] {
  return [...cues].sort((a, b) => a.t - b.t);
}

/**
 * Cues to use: the user's manual timings when present, otherwise the manifest's.
 */
export function effectiveCues(base: readonly Cue[], override: readonly Cue[] | null | undefined): Cue[] {
  return sortCues(override && override.length ? override : base);
}

/**
 * Tap-along draft → saved timings. The draft covers the first lines (from the start);
 * the base cues for later lines are kept if they come after the draft's last tap,
 * so stopping halfway doesn't lose the rest of the automatic timings.
 */
export function mergeDraft(lines: readonly LineRef[], draft: readonly Cue[], base: readonly Cue[]): Cue[] {
  if (!draft.length) return sortCues(base);
  const last = draft[draft.length - 1]!;
  const lastIdx = lines.findIndex((l) => sameLine(l, last));
  const later = new Set(lines.slice(lastIdx + 1).map((l) => `${l.block}#${l.line}`));
  const rest = base.filter((c) => c.t > last.t && (langOf(c) === "ar" || later.has(`${c.block}#${c.line}`)));
  return sortCues([...draft, ...rest]);
}

/** Tap-along: the line the next tap will mark (null when every line is marked). */
export function nextToMark(lines: readonly LineRef[], draft: readonly Cue[]): LineRef | null {
  return lines[draft.length] ?? null;
}

/** Tap-along: mark the next line as starting at time t. */
export function markNext(lines: readonly LineRef[], draft: readonly Cue[], t: number): Cue[] {
  const next = nextToMark(lines, draft);
  if (!next) return [...draft];
  const prevT = draft.length ? draft[draft.length - 1]!.t : 0;
  return [...draft, { block: next.block, line: next.line, t: Math.max(prevT, round2(t)) }];
}

/** Evenly spread cues over a duration (tests, and a placeholder before real timings). */
export function evenCues(lines: readonly LineRef[], duration: number, lead = 0): Cue[] {
  const span = Math.max(0, duration - lead);
  return lines.map((l, i) => ({ block: l.block, line: l.line, t: round2(lead + (span * i) / lines.length) }));
}

const round2 = (x: number) => Math.round(x * 100) / 100;

export function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}
