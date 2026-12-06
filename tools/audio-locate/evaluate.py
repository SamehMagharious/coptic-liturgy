"""Score the loose sound matcher on transcribed liturgy windows.

Usage: python3 evaluate.py transcripts.jsonl st-basil.json [report.json]
"""
import json
import sys
from collections import defaultdict

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from labels import LABELS  # noqa: E402
from matcher import Matcher, clean_asr, grams  # noqa: E402

rows = [json.loads(l) for l in open(sys.argv[1], encoding="utf-8")]
M = Matcher(sys.argv[2])
order, pos = M.order, M.pos
AHEAD, BEHIND = 18, 2  # position prior: candidates around where you were a few minutes ago


def near(iid, labels, k=2):
    p = pos[iid]
    return any(abs(p - pos[l]) <= k for l in labels)


# previous track's last item = where the app last knew you were
recs = defaultdict(list)
for key in LABELS:
    recs[key[0]].append(key)
last_known = {}
for rec, keys in recs.items():
    keys.sort(key=lambda k: k[1])
    prev = None
    for k in keys:
        labs = LABELS[k][0]
        if prev is not None:
            last_known[k] = prev
        elif labs:
            last_known[k] = labs[0]
        if labs:
            prev = labs[-1]

stats = defaultdict(lambda: defaultdict(int))
per_track = defaultdict(lambda: defaultdict(int))
examples = []
by_track_rows = defaultdict(list)
for r in rows:
    by_track_rows[(r["rec"], r["track"])].append(r)

for key, trs in by_track_rows.items():
    labels, in_content = LABELS[key]
    trs.sort(key=lambda r: r["start"])
    lk = last_known.get(key)
    lo = max(0, pos[lk] - BEHIND) if lk else 0
    window = set(order[lo: pos[lk] + AHEAD + 1]) if lk else set(order)
    prev_text = ""
    for r in trs:
        bucket = "in_app" if in_content else "not_in_app"
        S = stats[bucket]
        S["windows"] += 1
        heard = clean_asr(r["text"])
        if len(grams(heard)) < 4:
            S["silence_or_chant"] += 1
            per_track[key]["silent"] += 1
            prev_text = ""
            continue
        S["heard"] += 1
        a = M.rank(heard)  # no prior
        b = M.rank(heard, window)  # with position prior
        c = M.rank(prev_text + " " + heard, window) if prev_text else b  # + previous window (≈40 s of listening)
        prev_text = heard
        if not in_content:
            S["top1_any"] += 1
            continue
        top1 = lambda res: res[0][0] if res else None
        S["A_top1"] += top1(a) in labels
        S["A_top3"] += any(x[0] in labels for x in a[:3])
        S["A_near"] += bool(top1(a)) and near(top1(a), labels)
        S["B_top1"] += top1(b) in labels
        S["B_top3"] += any(x[0] in labels for x in b[:3])
        S["C_top1"] += top1(c) in labels
        S["chance_B"] += len(set(labels) & window) / max(1, len(window))
        if top1(b) in labels:
            S["B_ok_via_" + b[0][2]] += 1
        per_track[key]["heard"] += 1
        per_track[key]["B_ok"] += top1(b) in labels
        per_track[key]["A_ok"] += top1(a) in labels
        examples.append({"track": key[1], "rec": key[0], "start": r["start"], "heard": heard[:140],
                         "A": a[0][:2] if a else None, "B": b[0] if b else None, "ok_B": top1(b) in labels})

out = {"stats": {k: dict(v) for k, v in stats.items()},
       "per_track": {f"{k[0]}/{k[1]}": dict(v) for k, v in per_track.items()},
       "examples": examples}
print(json.dumps(out["stats"], indent=1))
for k, v in out["per_track"].items():
    print(f"{k:55} heard {v.get('heard',0):2}  silent {v.get('silent',0):2}  noPrior {v.get('A_ok',0):2}  prior {v.get('B_ok',0):2}")
if len(sys.argv) > 3:
    json.dump(out, open(sys.argv[3], "w", encoding="utf-8"), ensure_ascii=False, indent=1)
