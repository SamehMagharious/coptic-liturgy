"""Experiment 2: English Mass, belief tracking, and 'listen until confident'.

python3 exp2.py tune            -> pick tracker settings on the Ayad recording (dev)
python3 exp2.py report          -> all numbers for ayad / hedra / english
"""
import json
import os
import statistics as stats
import sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(__file__))
from labels import LABELS  # noqa: E402
from matcher2 import Matcher2, extra_english_from_source  # noqa: E402
from hmm import Tracker  # noqa: E402

LIT = os.path.join(os.path.dirname(__file__), "../../content/liturgies/st-basil.json")
SRC = os.environ.get("IMPORT_CACHE", "/home/claude/scripts")  # pages.json from tools/import
ROWS = {}
for path in (os.path.join(os.path.dirname(__file__), "transcripts-whisper-small.jsonl"), os.path.join(os.path.dirname(__file__), "transcripts-whisper-small-en.jsonl")):
    for l in open(path, encoding="utf-8"):
        r = json.loads(l)
        ROWS.setdefault(r["rec"], []).append(r)
for rec in ROWS:
    ROWS[rec].sort(key=lambda r: (r["track"], r["start"]))

M_APP = Matcher2(LIT)
M_FULL = Matcher2(LIT, extra_english_from_source(f"{SRC}/pages.json", f"{SRC}/pages2.json", LIT))


def labels_of(rec, r):
    return LABELS[(rec, r["track"])][0]


def scores_seq(M, rec):
    return [M.score_all(r["text"]) for r in ROWS[rec]]


# ------------------------------------------------------------------ follow along
def follow(M, rec, beta=12, p_stay=0.6, decay=0.6, k_max=6, start="known", cache=None):
    rows = ROWS[rec]
    sc = cache if cache is not None else scores_seq(M, rec)
    T = Tracker(len(M.order), p_stay=p_stay, k_max=k_max, decay=decay, beta=beta)
    first = next(labels_of(rec, r)[0] for r in rows if labels_of(rec, r))
    if start == "known":
        T.start_at(M.pos[first], spread=1)
    n = ok = near = 0
    prev = None
    confident = conf_ok = 0
    for r, s in zip(rows, sc):
        # one belief step per 20 s of elapsed time (clips are 20 s or 40 s apart)
        steps = 1 if prev is None or prev["track"] != r["track"] else max(1, round((r["start"] - prev["start"]) / 20))
        for _ in range(steps - 1):
            T.step(None, M.pos)
        T.step(s, M.pos)
        prev = r
        labs = labels_of(rec, r)
        if not labs:
            continue
        i, p = T.best()
        n += 1
        good = M.order[i] in labs
        ok += good
        near += any(abs(i - M.pos[l]) <= 2 for l in labs)
        if T.mass_near(i, 1) >= 0.7:
            confident += 1
            conf_ok += good
    return dict(n=n, right=ok / n, near=near / n, shown_confident=confident / n, right_when_confident=conf_ok / max(1, confident))


# ------------------------------------------------------- listen until confident
def find_place(M, rec, prior="window", max_clips=9, need=0.7, cache=None, contiguous_only=True):
    """Start a 'Find my place' session every 3rd clip; keep listening until the belief is
    concentrated (≥ need on one part ±1) or max_clips. prior: 'none' (anywhere) or 'window'
    (somewhere in the ~20 parts after where you were 5 minutes earlier)."""
    rows = ROWS[rec]
    sc = cache if cache is not None else scores_seq(M, rec)
    res = defaultdict(list)
    for s0 in range(0, len(rows), 3):
        if not labels_of(rec, rows[s0]):
            continue
        T = Tracker(len(M.order), p_stay=0.6, k_max=6, decay=0.6, beta=12)
        if prior == "window":
            # last known position: first part of the clip ~5 min earlier
            back = max(0, s0 - (15 if contiguous_only else 8))
            lk = labels_of(rec, rows[back]) or labels_of(rec, rows[s0])
            lo = M.pos[lk[0]] - 2
            T.start_between(lo, lo + 22)
        answered = None
        for k in range(max_clips):
            j = s0 + k
            if j >= len(rows) or rows[j]["track"] != rows[s0]["track"] and k > 0 and False:
                break
            if j >= len(rows):
                break
            T.step(sc[j], M.pos)
            i, _ = T.best()
            labs = labels_of(rec, rows[j]) or labels_of(rec, rows[s0])
            good = M.order[i] in labs or any(abs(i - M.pos[l]) <= 1 for l in labs)
            exact = M.order[i] in labs
            res[f"fixed_{(k + 1) * 20}s"].append(exact)
            if answered is None and T.mass_near(i, 1) >= need:
                answered = (k + 1, exact, good)
        if answered:
            res["answered"].append(1)
            res["answer_right"].append(answered[1])
            res["answer_time"].append(answered[0] * 20)
        else:
            res["answered"].append(0)
    out = {k: (sum(v) / len(v)) for k, v in res.items() if k != "answer_time"}
    out["median_time_s"] = stats.median(res["answer_time"]) if res["answer_time"] else None
    out["sessions"] = len(res["answered"])
    return out


def single_clip(M, rec, cache=None):
    """Old 'Find my place' on one clip, candidates = 20 parts after the previous track."""
    rows = ROWS[rec]
    sc = cache if cache is not None else scores_seq(M, rec)
    keys = sorted({r["track"] for r in rows})
    prevlast, lk = {}, None
    for t in keys:
        labs = LABELS[(rec, t)][0]
        prevlast[t] = lk or (labs[0] if labs else None)
        if labs:
            lk = labs[-1]
    n = heard = t1 = t3 = 0
    for r, s in zip(rows, sc):
        labs, inc = LABELS[(rec, r["track"])]
        if not inc or not labs:
            continue
        n += 1
        if not s:
            continue
        heard += 1
        base = M.pos[prevlast[r["track"]]]
        cand = {k: v for k, v in s.items() if base - 2 <= M.pos[k] <= base + 18}
        rk = sorted(cand, key=lambda k: -cand[k])
        t1 += bool(rk) and rk[0] in labs
        t3 += any(x in labs for x in rk[:3])
    return dict(clips=n, heard=heard / n, top1=t1 / max(1, heard), top3=t3 / max(1, heard))


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "report"
    caches = {(name, rec): scores_seq(M, rec) for name, M in (("app", M_APP), ("full", M_FULL)) for rec in ROWS}
    if mode == "tune":
        best = None
        for beta in (6, 9, 12, 16, 22):
            for p_stay in (0.4, 0.6, 0.75, 0.85):
                for decay in (0.4, 0.6):
                    r = follow(M_FULL, "ayad", beta, p_stay, decay, cache=caches[("full", "ayad")])
                    if not best or r["right"] > best[0]:
                        best = (r["right"], beta, p_stay, decay)
                    print(f"beta {beta:3} stay {p_stay} decay {decay}: ayad {r['right']:.0%}  hedra {follow(M_FULL, 'hedra', beta, p_stay, decay, cache=caches[('full', 'hedra')])['right']:.0%}  english {follow(M_FULL, 'english', beta, p_stay, decay, cache=caches[('full', 'english')])['right']:.0%}")
        print("best on ayad:", best)
    else:
        for rec in ("ayad", "hedra", "english"):
            print(f"== {rec}")
            for name, M in (("app English as-is", M_APP), ("English completed", M_FULL)):
                if rec != "english" and name.startswith("app"):
                    continue
                c = caches[("full" if M is M_FULL else "app", rec)]
                print(f"  [{name}] single clip:", {k: round(v, 2) for k, v in single_clip(M, rec, c).items()})
                print(f"  [{name}] follow along:", {k: round(v, 2) if isinstance(v, float) else v for k, v in follow(M, rec, cache=c).items()})
                for prior in ("window", "none"):
                    r = find_place(M, rec, prior, cache=c)
                    print(f"  [{name}] find my place, prior={prior}:", {k: round(v, 2) if isinstance(v, float) else v for k, v in r.items()})
