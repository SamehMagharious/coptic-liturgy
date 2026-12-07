/**
 * One listening session: buffers recognized text, turns it into belief updates every
 * LISTEN_TICK_MS, and says when the answer is confident. Pure (timers live in the UI hook).
 */
import { Belief } from "./belief";
import { LocateIndex, scoreHeard } from "./match";
import { normalizeLight } from "../search";

export const CONFIDENT_MASS = 0.7;
/** Give up waiting for confidence after this many ticks (3 minutes) and show the best guesses. */
export const MAX_FIND_TICKS = 9;

export type StartFrom = { kind: "around"; itemId: string } | { kind: "anywhere" };

export interface SessionUpdate {
  best: { itemId: string; p: number };
  confidence: number; // mass on best ±1 part
  confident: boolean;
  top: { itemId: string; p: number }[];
  heardSomething: boolean; // this tick had usable words
  ticks: number;
}

export class ListenSession {
  private belief: Belief;
  private finals: string[] = [];
  private partial = "";
  private consumedPartial = "";
  private transcript = "";
  ticks = 0;

  constructor(
    private index: LocateIndex,
    activeIds: string[],
    start: StartFrom,
  ) {
    this.belief = new Belief(activeIds);
    if (start.kind === "around" && activeIds.includes(start.itemId)) this.belief.startAround(start.itemId, 2, 20);
    else this.belief.startUniform();
  }

  addFinal(text: string) {
    let t = text;
    // a partial we already counted at the last tick may arrive again as a final: drop that part
    if (this.consumedPartial) {
      const n = normalizeLight(t).text;
      if (n.startsWith(this.consumedPartial)) t = t.slice(Math.min(t.length, this.consumedPartial.length));
      this.consumedPartial = "";
    }
    this.finals.push(t);
    this.transcript = (this.transcript + " " + text).slice(-400);
    this.partial = "";
  }

  setPartial(text: string) {
    this.partial = text;
  }

  /** Last words heard, for display. */
  recent(chars = 160): string {
    return (this.transcript + " " + this.partial).trim().slice(-chars);
  }

  tick(): SessionUpdate {
    let text = this.finals.join(" ");
    this.finals = [];
    if (!text.trim() && this.partial.trim()) {
      text = this.partial;
      this.consumedPartial = normalizeLight(this.partial).text;
    }
    const scores = scoreHeard(this.index, text);
    this.belief.step(scores.size ? scores : null);
    this.ticks++;
    const best = this.belief.best();
    const confidence = this.belief.confidence(best.itemId, 1);
    return {
      best,
      confidence,
      confident: confidence >= CONFIDENT_MASS,
      top: this.belief.top(3),
      heardSomething: scores.size > 0,
      ticks: this.ticks,
    };
  }
}

/**
 * Follow-along rule from the experiments: move on our own only by small forward steps,
 * ask before a jump, never move backward on our own.
 */
export function followDecision(
  activeIds: string[],
  currentId: string | null,
  u: Pick<SessionUpdate, "best" | "confident">,
  maxAutoStep = 3,
): "stay" | "move" | "ask" {
  if (!u.confident || u.best.itemId === currentId) return "stay";
  const from = currentId ? activeIds.indexOf(currentId) : -1;
  const to = activeIds.indexOf(u.best.itemId);
  if (from === -1) return "ask";
  const d = to - from;
  if (d > 0 && d <= maxAutoStep) return "move";
  return "ask";
}
