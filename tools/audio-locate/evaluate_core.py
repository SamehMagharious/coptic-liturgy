from collections import defaultdict
from labels import LABELS
AHEAD, BEHIND = 18, 2


def score(rows, M, matcher, rec):
    order, pos = M.order, M.pos
    keys = sorted(k for k in LABELS if k[0] == rec)
    last_known, prev = {}, None
    for k in keys:
        labs = LABELS[k][0]
        last_known[k] = prev if prev else (labs[0] if labs else None)
        if labs:
            prev = labs[-1]
    S = defaultdict(int)
    by = defaultdict(list)
    for r in rows:
        if r["rec"] == rec:
            by[(r["rec"], r["track"])].append(r)
    for key, trs in by.items():
        labels, inc = LABELS[key]
        if not inc:
            continue
        lk = last_known[key]
        window = set(order[max(0, pos[lk] - BEHIND): pos[lk] + AHEAD + 1])
        prev_text = ""
        for r in sorted(trs, key=lambda r: r["start"]):
            S["windows"] += 1
            heard = matcher.clean_asr(r["text"])
            if len(matcher.grams(heard)) < 4:
                prev_text = ""
                continue
            S["heard"] += 1
            a = M.rank(heard)
            b = M.rank(heard, window)
            c = M.rank(prev_text + " " + heard, window) if prev_text else b
            prev_text = heard
            t = lambda x: x[0][0] if x else None
            S["A1"] += t(a) in labels
            S["B1"] += t(b) in labels
            S["B3"] += any(x[0] in labels for x in b[:3])
            S["C1"] += t(c) in labels
            S["cop"] += bool(b) and t(b) in labels and b[0][2] == "copAr"
    return S
