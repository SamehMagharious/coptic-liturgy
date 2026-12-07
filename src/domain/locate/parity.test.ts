/**
 * Parity with the Python experiment (tools/audio-locate/exp2.py): the same recognizer
 * transcripts of three recorded liturgies, the same labels, the same procedures. The TS port
 * must reproduce the Python results within ±3 percentage points.
 */
import { describe, expect, it } from "vitest";
import basil from "../../../content/liturgies/st-basil.json";
import extraEn from "../../../content/locate/st-basil.en.json";
import labelsJson from "../../../tools/audio-locate/labels.json";
import arRaw from "../../../tools/audio-locate/transcripts-whisper-small.jsonl?raw";
import enRaw from "../../../tools/audio-locate/transcripts-whisper-small-en.jsonl?raw";
import { Liturgy } from "../content/schema";
import { Belief, buildLocateIndex, scoreHeard } from "./index";

interface Row {
  rec: string;
  track: string;
  start: number;
  text: string;
}

const lit = Liturgy.parse(basil);
const index = buildLocateIndex(lit, extraEn as Record<string, string[]>);
const order = lit.sections.flatMap((s) => s.items.map((i) => i.id));
const pos = new Map(order.map((id, i) => [id, i]));
const LABELS = labelsJson as Record<string, { labels: string[]; content: boolean }>;

const rows: Record<string, Row[]> = {};
for (const line of (arRaw + "\n" + enRaw).split("\n")) {
  if (!line.trim()) continue;
  const r = JSON.parse(line) as Row;
  (rows[r.rec] ??= []).push(r);
}
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
for (const rec in rows) rows[rec]!.sort((a, b) => cmp(a.track, b.track) || a.start - b.start);

const labelsOf = (r: Row) => LABELS[`${r.rec}|${r.track}`]!.labels;
const scoreCache = new Map<string, Map<string, number>[]>();
const scores = (rec: string) => {
  if (!scoreCache.has(rec)) scoreCache.set(rec, rows[rec]!.map((r) => scoreHeard(index, r.text)));
  return scoreCache.get(rec)!;
};
const near = (id: string, labs: string[], k: number) => labs.some((l) => Math.abs(pos.get(id)! - pos.get(l)!) <= k);

function follow(rec: string) {
  const rs = rows[rec]!;
  const sc = scores(rec);
  const T = new Belief(order);
  const first = rs.map(labelsOf).find((l) => l.length)![0]!;
  T.startAt(first, 1);
  let n = 0;
  let ok = 0;
  let prev: Row | null = null;
  rs.forEach((r, i) => {
    const steps = !prev || prev.track !== r.track ? 1 : Math.max(1, Math.round((r.start - prev.start) / 20));
    for (let s = 0; s < steps - 1; s++) T.step(null);
    T.step(sc[i]!);
    prev = r;
    const labs = labelsOf(r);
    if (!labs.length) return;
    n++;
    ok += labs.includes(T.best().itemId) ? 1 : 0;
  });
  return ok / n;
}

function findPlace(rec: string, prior: "window" | "none") {
  const rs = rows[rec]!;
  const sc = scores(rec);
  let sessions = 0;
  let answered = 0;
  let right = 0;
  for (let s0 = 0; s0 < rs.length; s0 += 3) {
    if (!labelsOf(rs[s0]!).length) continue;
    sessions++;
    const T = new Belief(order);
    if (prior === "window") {
      const back = Math.max(0, s0 - 15);
      const lk = labelsOf(rs[back]!).length ? labelsOf(rs[back]!) : labelsOf(rs[s0]!);
      T.startAround(lk[0]!, 2, 20);
    }
    for (let k = 0; k < 9 && s0 + k < rs.length; k++) {
      const j = s0 + k;
      T.step(sc[j]!);
      const best = T.best().itemId;
      const labs = labelsOf(rs[j]!).length ? labelsOf(rs[j]!) : labelsOf(rs[s0]!);
      if (T.confidence(best, 1) >= 0.7) {
        answered++;
        right += labs.includes(best) ? 1 : 0;
        break;
      }
    }
  }
  return { answered: answered / sessions, right: right / Math.max(1, answered) };
}

const TOL = 0.03;

describe("parity with the Python experiment", () => {
  it.each([
    ["ayad", 0.95, 0.77],
    ["hedra", 0.87, 0.78],
    ["english", 0.81, 0.81],
  ])("listen until confident, nearby prior: %s", (rec, answered, right) => {
    const r = findPlace(rec, "window");
    expect(Math.abs(r.answered - answered), `answered ${r.answered.toFixed(3)}`).toBeLessThanOrEqual(TOL);
    expect(Math.abs(r.right - right), `right ${r.right.toFixed(3)}`).toBeLessThanOrEqual(TOL);
  });

  it.each([
    ["ayad", 0.91, 0.84],
    ["hedra", 0.82, 0.69],
    ["english", 0.74, 0.87],
  ])("listen until confident, no prior: %s", (rec, answered, right) => {
    const r = findPlace(rec, "none");
    expect(Math.abs(r.answered - answered), `answered ${r.answered.toFixed(3)}`).toBeLessThanOrEqual(TOL);
    expect(Math.abs(r.right - right), `right ${r.right.toFixed(3)}`).toBeLessThanOrEqual(TOL);
  });

  it.each([
    ["ayad", 0.64],
    ["hedra", 0.56],
    ["english", 0.72],
  ])("follow along: %s", (rec, right) => {
    const r = follow(rec);
    expect(Math.abs(r - right), `right ${r.toFixed(3)}`).toBeLessThanOrEqual(TOL);
  });

  it("near helper sanity", () => {
    expect(near(order[3]!, [order[4]!], 1)).toBe(true);
  });
});
