"""Evaluate acoustic scores with the exp2.py protocols (same clips, labels, tracker).
python3 evaluate.py tune|report"""
import os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
import exp2  # noqa: E402
from acoustic import ORDER  # noqa: E402

M = exp2.M_FULL
assert M.order == ORDER, "item order differs"
RAW = "/home/claude/acoustic_cache/raw"


import json  # noqa: E402


def restrict(rec, kind="q8", win=20, delta=2):
    """Evaluate only the clips that have acoustic scores (same subset for every method)."""
    keys = json.load(open(f"{RAW}/{kind}_{rec}_w{win:g}_d{delta:g}.npy.keys.json"))
    by = {f"{r['track']}|{r['start']}": r for r in exp2.ROWS[rec]}
    exp2.ROWS[rec] = [by[k] for k in keys]
    _text.pop(rec, None)


def acoustic_dicts(kind, rec, win, delta, K, norm="median"):
    R = np.load(f"{RAW}/{kind}_{rec}_w{win:g}_d{delta:g}.npy")
    out = []
    for r in R:
        med = np.median(r)
        if norm == "median":
            s = np.maximum(0, r - med) / K
        else:  # relative to the spread of this clip
            spread = max(np.percentile(r, 95) - med, 1e-3)
            s = np.minimum(np.maximum(0, r - med) / spread * K, 3.0)
        out.append({ORDER[i]: float(v) for i, v in enumerate(s) if v > 0})
    return out


_text = {}


def text_dicts(rec):
    if rec not in _text:
        _text[rec] = exp2.scores_seq(M, rec)
    return _text[rec]


def fuse(a, b, w):
    out = []
    for x, y in zip(a, b):
        d = dict(y)
        for k, v in x.items():
            d[k] = d.get(k, 0) + w * v
        out.append(d)
    return out


def all_items_topk(rec, sc):
    n = t1 = t3 = 0
    for r, s in zip(exp2.ROWS[rec], sc):
        labs, inc = exp2.LABELS[(rec, r["track"])]
        if not inc or not labs:
            continue
        n += 1
        rk = sorted(s, key=lambda k: -s[k])
        t1 += bool(rk) and rk[0] in labs
        t3 += any(x in labs for x in rk[:3])
    return t1 / n, t3 / n


def metrics(rec, sc):
    a1, a3 = all_items_topk(rec, sc)
    sc1 = exp2.single_clip(M, rec, cache=sc)
    fw = exp2.find_place(M, rec, "window", cache=sc)
    fn = exp2.find_place(M, rec, "none", cache=sc)
    fo = exp2.follow(M, rec, cache=sc)
    return dict(all1=a1, all3=a3, near1=sc1["top1"], near3=sc1["top3"],
                w_ans=fw["answered"], w_right=fw.get("answer_right", 0), w_t=fw["median_time_s"],
                n_ans=fn["answered"], n_right=fn.get("answer_right", 0), n_t=fn["median_time_s"],
                follow=fo["right"], n20=fn.get("fixed_20s", 0), n60=fn.get("fixed_60s", 0))


def row(name, m):
    f = lambda x: "  -  " if x is None else f"{x:4.0f}s" if x > 1.5 else f"{x:5.2f}"
    return f"{name:34} " + " ".join(f(m[k]) for k in ("all1", "all3", "near1", "near3", "w_ans", "w_right", "w_t", "n_ans", "n_right", "n_t", "n20", "n60", "follow"))


HDR = f"{'':34} {'all1':>5} {'all3':>5} {'nr1':>5} {'nr3':>5} {'wAns':>5} {'wOK':>5} {'wT':>5} {'nAns':>5} {'nOK':>5} {'nT':>5} {'n@20':>5} {'n@60':>5} {'foll':>5}"

if __name__ == "__main__":
    mode = sys.argv[1]
    if mode == "tune":
        rec = sys.argv[2] if len(sys.argv) > 2 else "ayad"
        kind = sys.argv[3] if len(sys.argv) > 3 else "q8"
        print(HDR)
        print(row(f"{rec} whisper text", metrics(rec, text_dicts(rec))))
        for win in (20, 10):
            for d in (1, 2, 3, 4):
                if not os.path.exists(f"{RAW}/{kind}_{rec}_w{win:g}_d{d:g}.npy"):
                    continue
                for norm, Ks in (("median", (10, 20, 40, 80)), ("spread", (0.25, 0.5, 1.0))):
                    for K in Ks:
                        print(row(f"w{win} d{d} {norm} K{K}", metrics(rec, acoustic_dicts(kind, rec, win, d, K, norm))), flush=True)


def acoustic_debiased(kind, rec, win, delta, K, bias_from=None):
    """Subtract each item's typical excess score (its text length/letter mix makes it match
    anything a bit), estimated on OTHER tracks (bias_from=None: same recording, other tracks;
    else a list of other recordings)."""
    R = np.load(f"{RAW}/{kind}_{rec}_w{win:g}_d{delta:g}.npy")
    X = R - np.median(R, axis=1, keepdims=True)
    tracks = np.array([r["track"] for r in exp2.ROWS[rec]])
    out = []
    if bias_from:
        B = np.concatenate([(lambda Q: Q - np.median(Q, axis=1, keepdims=True))(np.load(f"{RAW}/{kind}_{o}_w{win:g}_d{delta:g}.npy")) for o in bias_from])
        bias_all = np.median(B, axis=0)
    for i, x in enumerate(X):
        bias = bias_all if bias_from else np.median(X[tracks != tracks[i]], axis=0)
        s = np.minimum(np.maximum(0, x - bias) / K, 3.0)
        out.append({ORDER[j]: float(v) for j, v in enumerate(s) if v > 0})
    return out


def fuse_run(rec, kind="q8", win=20, d=2, K=40):
    print(HDR)
    t = text_dicts(rec)
    print(row(f"{rec} whisper text", metrics(rec, t)))
    ac = acoustic_dicts(kind, rec, win, d, K)
    print(row(f"acoustic w{win} d{d} K{K}", metrics(rec, ac)))
    for KK in (20, 40, 80):
        print(row(f"acoustic debiased(track) K{KK}", metrics(rec, acoustic_debiased(kind, rec, win, d, KK))))
    for w in (0.5, 1.0):
        print(row(f"fused text+{w}*acoustic", metrics(rec, fuse(ac, t, w))))


def report(recs, kind="q8", win=20, d=2, K=40):
    print(HDR)
    for rec in recs:
        restrict(rec, kind, win, d)
        t = text_dicts(rec)
        ac = acoustic_dicts(kind, rec, win, d, K)
        from acoustic import MODE
        others = [o for o in ("ayad", "hedra", "english") if o != rec and MODE[o] == MODE[rec] and os.path.exists(f"{RAW}/{kind}_{o}_w{win:g}_d{d:g}.npy")]
        rows = [("whisper text (baseline)", t), (f"acoustic d{d} K{K}", ac)]
        if others:
            rows.append((f"acoustic debiased ({'+'.join(others)})", acoustic_debiased(kind, rec, win, d, K, bias_from=others)))
        for wt in (0.5, 1.0):
            rows.append((f"fused {wt}*text + acoustic", fuse(ac, [{k: wt * v for k, v in x.items()} for x in t], 1.0)))
        n = len(exp2.ROWS[rec])
        for name, sc in rows:
            print(row(f"{rec[:6]} n={n} {name}"[:34], metrics(rec, sc)), flush=True)


if __name__ == "__main__" and sys.argv[1] == "report":
    report(sys.argv[2:] or ["ayad", "hedra", "english"])
