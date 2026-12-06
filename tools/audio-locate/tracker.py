"""Simulate auto-follow: one start position, then every clip (in order, silence included)
can only move the estimate forward a little. Accuracy = what the app shows after each clip."""
import json, sys, importlib
sys.path.insert(0, __import__("os").path.dirname(__file__))
import matcher
from labels import LABELS
LIT = __import__("os").path.join(__import__("os").path.dirname(__file__), "../../content/liturgies/st-basil.json")
rows = [json.loads(l) for l in open(__import__("os").path.join(__import__("os").path.dirname(__file__), "transcripts-whisper-small.jsonl"), encoding="utf-8")]
matcher.LOOP_CLEAN = True
M = matcher.Matcher(LIT)
order, pos = M.order, M.pos


def run(rec, ahead=12, back=1, lam=0.25, tau=0.12, verbose=False, recover=False):
    rs = sorted((r for r in rows if r["rec"] == rec), key=lambda r: (r["track"], r["start"]))
    first = next(LABELS[(rec, r["track"])][0][0] for r in rs if LABELS[(rec, r["track"])][0])
    p = pos[first]
    n = ok = near = 0
    stale = 0  # clips with speech but no confident match
    log = []
    for r in rs:
        labels, inc = LABELS[(rec, r["track"])]
        lost = recover and stale >= 3
        a, b = (40, 4) if lost else (ahead, back)
        cands = set(order[max(0, p - b): p + a + 1])
        res = M.rank(r["text"], cands)
        moved = False
        if res:
            # prefer nearby parts: penalise how far ahead (or behind) a candidate is
            scored = [(iid, s - lam * abs(pos[iid] - p) / a) for iid, s, _ in res]
            iid, s = max(scored, key=lambda x: x[1])
            if s >= tau:
                p, moved = pos[iid], True
                stale = 0
            else:
                stale += 1
        if labels:  # clips from parts not in the app (St. Gregory) are not scored
            n += 1
            ok += order[p] in labels
            near += any(abs(p - pos[l]) <= 2 for l in labels)
        log.append((r["track"][:26], int(r["start"]), order[p], order[p] in labels if labels else None, moved))
    if verbose:
        for x in log:
            print(f"   {x[0]:26} {x[1]:4}  shows {x[2]:22} {'OK ' if x[3] else ('-- ' if x[3] is None else 'XX ')} {'moved' if x[4] else ''}")
    return n, ok, near


if __name__ == "__main__":
    print("tune on ayad:")
    best = None
    for ahead in (8, 12, 18):
        for lam in (0.0, 0.15, 0.3, 0.5):
            for tau in (0.08, 0.12, 0.18, 0.25):
                n, ok, near = run("ayad", ahead, 1, lam, tau)
                if not best or ok > best[0]:
                    best = (ok, ahead, lam, tau)
    ok, ahead, lam, tau = best
    print(f"  best: ahead={ahead} lam={lam} tau={tau}")
    for rec in ("ayad", "hedra"):
        n, ok, near = run(rec, ahead, 1, lam, tau)
        print(f"  {rec:6} clips {n:3}  shows the right part {ok/n:.0%}   within 2 parts {near/n:.0%}")
    print("defaults (ahead=12, lam=0.25, tau=0.12):")
    for rec in ("ayad", "hedra"):
        n, ok, near = run(rec)
        print(f"  {rec:6} clips {n:3}  shows the right part {ok/n:.0%}   within 2 parts {near/n:.0%}")
    if len(sys.argv) > 1:
        run(sys.argv[1], ahead, 1, lam, tau, verbose=True)
