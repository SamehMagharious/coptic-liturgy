/**
 * Lab parity: replays the lab's cached acoustic posteriors and recognizer text through Locator2 with the lab's own
 * probes and ground truth, and compares find/follow metrics with the lab's P4 results (iteration 4).
 * Needs /home/claude/lab (tools/locate2/export_lab.py + export_parity.py); runs only with LOCATE2_LAB=1.
 *   LOCATE2_LAB=1 npx vitest run src/domain/locate2/parity.lab.test.ts      (≈ 10–20 min)
 *   LOCATE2_LAB=1 LOCATE2_RECS=a_minasamy,b_reda ...                         (a subset)
 * Word spotting (lab iteration 5, "P4 + WS step 4"; needs export_lab.py --ws): LOCATE2_WS=1 instead of LOCATE2_LAB=1.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import basil from "../../../content/liturgies/st-basil.json";
import extraEn from "../../../content/locate/st-basil.en.json";
import fcTokens from "../../../content/locate/st-basil.fc-ar.tokens.json";
import enTokens from "../../../content/locate/st-basil.en-small.tokens.json";
import { Liturgy } from "../content/schema";
import { buildLocateIndex } from "../locate/match";
import type { TokenText } from "./data";
import { roundHalfEven } from "./layout";
import { Locator2 } from "./locator";
import { buildWordText } from "./words";
import fractionsFile from "../../../content/locate/fractions.json";

const LAB = "/home/claude/lab";
const RUN = process.env.LOCATE2_LAB === "1" && existsSync(`${LAB}/export/locate2-probes.json`);
const RUN_WS = process.env.LOCATE2_WS === "1" && existsSync(`${LAB}/export/locate2-ws.json`);

interface Setup {
  lang: "ar" | "en";
  model: "fc-ar" | "en-small";
  active: string[];
  fractionSeasons: string[];
  durations: Record<string, number>;
  text: string;
}
interface Span { start: number; end: number; item: string }
interface OrderSpan { start: number; end: number; lo: number; hi: number }
interface Metrics { n: number; answered: number; right: number | null; wrong_lock: number; median_lock: number | null; right60: number }
interface Probes {
  seconds: number;
  spoken: number[];
  chant: number[];
  follow: [number, string | null][];
  spans: Span[];
  orderSpans: OrderSpan[];
  gapHold: number;
  lab: { spoken: Metrics; chant: Metrics; follow: number } | null;
}

// ---- .npy (float16, C or Fortran order) --------------------------------------------------------------------------
const F16 = (() => {
  const t = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) {
    const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
    t[h] = e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
  }
  return t;
})();
class Npy {
  readonly T: number;
  readonly V: number;
  private readonly data: Uint16Array;
  private readonly fortran: boolean;
  constructor(path: string) {
    const buf = readFileSync(path);
    const hlen = buf.readUInt16LE(8);
    const header = buf.subarray(10, 10 + hlen).toString("latin1");
    if (!header.includes("'<f2'")) throw new Error("expected float16: " + header);
    this.fortran = header.includes("'fortran_order': True");
    const [T, V] = header.match(/\((\d+), (\d+)\)/)!.slice(1).map(Number) as [number, number];
    this.T = T;
    this.V = V;
    const off = 10 + hlen;
    this.data = new Uint16Array(buf.buffer, buf.byteOffset + off, T * V);
  }
  /** rows [a, b) as float32, NaN/−inf → −100, clipped at −100 (as the lab) */
  rows(a: number, b: number): Float32Array {
    const { V, T } = this;
    const out = new Float32Array((b - a) * V);
    for (let t = a; t < b; t++)
      for (let v = 0; v < V; v++) {
        let x = F16[this.data[this.fortran ? v * T + t : t * V + v]!]!;
        if (!(x >= -100)) x = -100;
        out[(t - a) * V + v] = x;
      }
    return out;
  }
}

// ---- ground truth (lab harness2) ------------------------------------------------------------------------------
function truth(P: Probes, pos: Map<string, number>, t: number): [number, number] | null {
  for (const s of P.spans) if (s.start <= t && t < s.end) { const p = pos.get(s.item)!; return [p - 1, p + 1]; }
  for (const s of P.orderSpans) if (s.start <= t && t < s.end) return [s.lo - 1, s.hi + 1];
  const it = truthAt(P, t);
  if (!it) return null;
  const p = pos.get(it)!;
  return [p - 1, p + 1];
}
function truthAt(P: Probes, t: number): string | null {
  let prev: Span | null = null;
  for (const s of P.spans) {
    if (s.start <= t && t < s.end) return s.item;
    if (s.end <= t) prev = s;
  }
  return prev && t - prev.end <= P.gapHold ? prev.item : null;
}
function right(P: Probes, pos: Map<string, number>, t: number, item: string | null): boolean | null {
  const tr = truth(P, pos, t);
  if (!tr || !item) return null;
  const p = pos.get(item)!;
  return tr[0] <= p && p <= tr[1];
}

// ---- replay ---------------------------------------------------------------------------------------------------
const LENS = [5, 10, 15, 20];
const FPS = { "fc-ar": 12.5, "en-small": 25 } as const;

class Replay {
  readonly loc: Locator2;
  private readonly memo = new Map<number, Float32Array | null>();
  private readonly text: [number, number, string][];
  readonly nT: number;
  spotMs = 0;
  spots = 0;
  private readonly words: [number, string][] | null;
  constructor(
    readonly rec: string,
    readonly S: Setup,
    readonly E: Npy,
    order: string[],
    index: ReturnType<typeof buildLocateIndex>,
    ws?: { lit: Liturgy; words: [number, string][]; offsets: Record<string, number> },
  ) {
    this.words = ws?.words ?? null;
    this.loc = new Locator2({
      model: S.model,
      order,
      activeItemIds: S.active,
      tokens: (S.model === "fc-ar" ? fcTokens : enTokens) as unknown as TokenText,
      durations: S.durations,
      fractionSeasons: new Set(S.fractionSeasons),
      textIndex: index,
      ...(ws
        ? {
            words: buildWordText(ws.lit, (fractionsFile as unknown as { fractions: { season: string; anyTime: boolean; ar?: string }[] }).fractions),
            wsOffsets: ws.offsets,
          }
        : { params: { useWS: false } }),
    });
    const tr = JSON.parse(readFileSync(`${LAB}/cache/${rec}.${S.text}.json`, "utf8")) as {
      segments: { start: number; end: number; proc: number; text: string }[];
    };
    this.text = tr.segments.map((s) => [s.end + s.proc, s.start, " " + s.text]);
    this.nT = Math.floor(Math.floor(E.T / FPS[S.model]) / 5);
  }
  /** per-segment raw scores for grid point k and window index li (lab locate.grid / seg.seg_grid) */
  raw(k: number, li: number): Float32Array | null {
    const key = k * 4 + li;
    if (this.memo.has(key)) return this.memo.get(key)!;
    const fps = FPS[this.S.model];
    const T = 5 * (k + 1), L = LENS[li]!;
    const a = roundHalfEven((T - L) * fps), b = roundHalfEven(T * fps);
    let r: Float32Array | null = null;
    if (a >= 0) {
      const t0 = performance.now();
      r = this.loc.spotSegments(this.E.rows(a, b), b - a, this.E.V);
      this.spotMs += performance.now() - t0;
      this.spots++;
    }
    this.memo.set(key, r);
    return r;
  }
  heard(t0: number, t: number): string {
    const lo = Math.max(t0, t - 20);
    return this.text.filter(([av, st]) => lo < av && av <= t && st >= t0 - 1).map((x) => x[2]).join("");
  }
  /** lab WSLocator: words first heard in [max(t0, t − 60), t) whose 5 s block has been decoded by t */
  heardWords(t0: number, t: number): string[] | undefined {
    if (!this.words) return undefined;
    const lo = Math.max(t0, t - 60);
    const out: string[] = [];
    for (const [tw, w] of this.words) {
      if (tw < lo) continue;
      if (tw >= t) break;
      if ((Math.floor(tw / 5) + 1) * 5 <= t + 1e-6) out.push(w);
    }
    return out;
  }
  /** lab PosLocator.feed loop, 1 s steps; calls onUpdate after each tracker update */
  run(s: number, maxS: number, hint: string | undefined, each: (t: number) => boolean | void): void {
    this.loc.reset(hint);
    const sr = 16000;
    let t = s, t0 = NaN, last = NaN;
    while (t < s + maxS) {
      const t2 = t + 1.0;
      const len = Math.floor(t2 * sr) - Math.floor(t * sr);
      t = t2;
      if (Number.isNaN(t0)) t0 = last = t - len / sr;
      if (t - last >= 5) {
        const k = Math.floor(t / 5) - 1, heard = t - t0;
        const Lmax = Math.min(20, Math.floor(heard / 5) * 5);
        const raw = Lmax >= 5 && k >= 0 && k < this.nT ? this.raw(k, LENS.indexOf(Lmax)) : null;
        this.loc.ingest(raw, Lmax, this.heard(t0, t), this.heardWords(t0, t));
        last = t;
      }
      if (each(t)) return;
    }
  }
}

function summarize(fr: { answered: boolean; t: number | null; right: boolean | null }[]): Metrics {
  const ans = fr.filter((r) => r.answered), rt = ans.filter((r) => r.right);
  const ts = rt.map((r) => r.t!).sort((x, y) => x - y);
  const med = ts.length ? (ts.length % 2 ? ts[(ts.length - 1) / 2]! : (ts[ts.length / 2 - 1]! + ts[ts.length / 2]!) / 2) : null;
  return {
    n: fr.length,
    answered: ans.length / fr.length,
    right: ans.length ? rt.length / ans.length : null,
    wrong_lock: ans.filter((r) => r.right === false).length / fr.length,
    median_lock: med,
    right60: rt.filter((r) => r.t! <= 60).length / fr.length,
  };
}

type LabResult = { spoken: Metrics; chant: Metrics; follow: number } | null;

function parity(tag: string, wsMode: boolean): void {
    const lit = Liturgy.parse(basil);
    const order = lit.sections.flatMap((s) => s.items.map((i) => i.id));
    const pos = new Map(order.map((k, i) => [k, i]));
    const index = buildLocateIndex(lit, extraEn as Record<string, string[]>);
    const setups = JSON.parse(readFileSync(`${LAB}/export/locate2-parity.json`, "utf8")) as Record<string, Setup>;
    const probes = JSON.parse(readFileSync(`${LAB}/export/locate2-probes.json`, "utf8")) as Record<string, Probes>;
    const wsx = wsMode
      ? (JSON.parse(readFileSync(`${LAB}/export/locate2-ws.json`, "utf8")) as Record<
          string,
          { offsets: Record<string, number>; words: [number, string][]; lab: LabResult }
        >)
      : null;
    const all = wsx ? Object.keys(wsx) : Object.keys(probes).filter((r) => setups[r]);
    const recs = (process.env.LOCATE2_RECS ?? all.join(",")).split(",");
    const report: Record<string, unknown> = {};
    const lines: string[] = [];
    for (const rec of recs) {
      const S = setups[rec]!, P = probes[rec]!;
      const labRes: LabResult = wsx ? wsx[rec]!.lab : P.lab;
      const E = new Npy(`${LAB}/emit/${rec}.${S.model === "fc-ar" ? "fc" : "en"}.npy`);
      const R = new Replay(rec, S, E, order, index, wsx ? { lit, words: wsx[rec]!.words, offsets: wsx[rec]!.offsets } : undefined);
      const find = (s: number) => {
        let res = { answered: false, t: null as number | null, right: null as boolean | null };
        R.run(s, 180, undefined, (t) => {
          const c = R.loc.candidates[0];
          if (c && c.conf >= 0.7) {
            res = { answered: true, t: Math.round((t - s) * 10) / 10, right: right(P, pos, t, c.itemId) };
            return true;
          }
        });
        return res;
      };
      const spoken = summarize(P.spoken.map(find));
      const chant = summarize(P.chant.map(find));
      const fo: number[] = [];
      let updMs = 0, upd = 0;
      for (const [s, hint] of P.follow) {
        let ok = 0, tot = 0;
        const end = Math.min(s + 600, P.seconds);
        const t0 = performance.now();
        R.run(s, end - s, hint ?? undefined, (t) => {
          const r = right(P, pos, t, R.loc.candidates[0]?.itemId ?? null);
          if (r !== null) { tot++; ok += r ? 1 : 0; }
        });
        updMs += performance.now() - t0;
        upd += Math.floor((end - s) / 5);
        if (tot) fo.push(ok / tot);
      }
      const follow = fo.reduce((a, x) => a + x, 0) / fo.length;
      report[rec] = { spoken, chant, follow, lab: labRes, spotMsPerWindow: R.spotMs / Math.max(1, R.spots), tokens: R.loc.layout.toks.length, segments: R.loc.layout.segItem.length };
      const f = (m: Metrics) => `${Math.round(m.answered * 100)}/${m.right === null ? "-" : Math.round(m.right * 100)}/${Math.round(m.wrong_lock * 100)}/${m.median_lock ?? "-"}`;
      lines.push(`${rec.padEnd(11)} TS ${f(spoken)} · ${f(chant)} · ${follow.toFixed(2)}   LAB ${labRes ? `${f(labRes.spoken)} · ${f(labRes.chant)} · ${labRes.follow.toFixed(2)}` : "-"}   spot ${(R.spotMs / Math.max(1, R.spots)).toFixed(0)} ms/window, follow ${(updMs / Math.max(1, upd)).toFixed(0)} ms/update`);
      writeFileSync(`${LAB}/export/locate2-parity-ts${tag}.json`, JSON.stringify(report, null, 1));
      writeFileSync(`${LAB}/export/locate2-parity-ts${tag}.txt`, lines.join("\n") + "\n");
      if (labRes) {
        for (const kind of ["spoken", "chant"] as const) {
          const a = kind === "spoken" ? spoken : chant, b = labRes[kind];
          expect(Math.abs(a.answered - b.answered), `${rec} ${kind} answered`).toBeLessThanOrEqual(0.1);
          expect(Math.abs(a.wrong_lock - b.wrong_lock), `${rec} ${kind} wrong`).toBeLessThanOrEqual(0.1);
        }
        expect(Math.abs(follow - labRes.follow), `${rec} follow`).toBeLessThanOrEqual(0.05);
      }
    }
}

describe.skipIf(!RUN)("Locator2 lab parity (P4)", () => {
  it("reproduces the lab's find/follow numbers", () => parity("", false), 3 * 60 * 60 * 1000);
});

describe.skipIf(!RUN_WS)("Locator2 lab parity (P4 + word spotting, iteration 5)", () => {
  it("reproduces the lab's find/follow numbers", () => parity("-ws", true), 3 * 60 * 60 * 1000);
});
