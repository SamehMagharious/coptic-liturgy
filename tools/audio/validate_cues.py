#!/usr/bin/env python3
"""Sanity check for auto_cues.py against rough anchors from speech recognition.

Anchors: Whisper (language "ar", word timestamps) sometimes writes a chanted Coptic word close to its
Arabic-letter spelling. A recognized word whose consonant skeleton matches a word found in exactly one
line of the text gives "line L is being sung at time t". For each anchor we measure how far t falls
outside line L's predicted interval (0 = inside), for the auto cues and for two baselines.

Usage:
  python3 tools/audio/validate_cues.py WORDS.json   # {key: [[start, end, word, prob], ...]}
Keys and audio come from a mapping file given with --map (JSON {key: {"item": id, "audio": path,
"origin": url}}), default: the Ayad set used in the experiments.
"""
from __future__ import annotations

import argparse
import difflib
import json
import re
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import auto_cues as ac  # noqa: E402

FOLD = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ى": "ي", "ة": "ه", "ؤ": "و", "ئ": "ي", "ث": "ت", "ذ": "د",
                      "ظ": "ض", "ق": "ك", "ص": "س", "ط": "ت"})
CONS = re.compile(r"[اويءً-ْ\s\W]")


def skel(w: str) -> str:
    return CONS.sub("", w.translate(FOLD))


def anchors(words, seq):
    """[(t, [seq position])]: recognized words aligned in order to the text's words (Needleman–Wunsch on
    consonant skeletons); confident pairs become anchors."""
    tgt = [(p, skel(w)) for p, (_, _, text) in enumerate(seq) for w in text.split()]
    tgt = [(p, k) for p, k in tgt if len(k) >= 2]
    hyp, last = [], None
    for st, en, w, _ in words:
        k = skel(w)
        if len(k) >= 2 and k != last:  # drop loops ("اوه اوه اوه")
            hyp.append(((st + en) / 2, k))
        last = k
    n, m = len(hyp), len(tgt)
    if not n or not m:
        return []
    sim = np.zeros((n, m))
    for i, (_, h) in enumerate(hyp):
        for j, (_, t) in enumerate(tgt):
            sim[i, j] = difflib.SequenceMatcher(None, h, t).ratio()
    GAP = -0.4
    D = np.zeros((n + 1, m + 1))
    D[1:, 0] = GAP * np.arange(1, n + 1)
    D[0, 1:] = GAP * np.arange(1, m + 1)
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            sc = 2 * sim[i - 1, j - 1] - 1.2
            D[i, j] = max(D[i - 1, j - 1] + sc, D[i - 1, j] + GAP, D[i, j - 1] + GAP)
    out, i, j = [], n, m
    while i > 0 and j > 0:
        sc = 2 * sim[i - 1, j - 1] - 1.2
        if np.isclose(D[i, j], D[i - 1, j - 1] + sc):
            if sim[i - 1, j - 1] >= 0.75 and len(tgt[j - 1][1]) >= 3:
                out.append((hyp[i - 1][0], [tgt[j - 1][0]]))
            i, j = i - 1, j - 1
        elif np.isclose(D[i, j], D[i - 1, j] + GAP):
            i -= 1
        else:
            j -= 1
    return out[::-1]


def err(t, positions, starts, end):
    best = 1e9
    for p in positions:
        a = starts[p]
        b = starts[p + 1] if p + 1 < len(starts) else end
        best = min(best, 0.0 if a <= t < b else min(abs(t - a), abs(t - b)))
    return best


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("words")
    ap.add_argument("--map")
    a = ap.parse_args()
    words = json.loads(Path(a.words).read_text())
    if a.map:
        mapping = json.loads(Path(a.map).read_text())
    else:
        sys.path.insert(0, "/home/claude/asr/scripts")
        from hymn_set import HYMNS  # type: ignore

        mapping = {k: {"item": item, "audio": f"/home/claude/asr/hymns/{k}__ayad.mp3",
                       "origin": "Congregation_Responses"} for k, (item, _) in HYMNS.items()}
    lit = ac.load_liturgy("st-basil")
    items = {it["id"]: it for s in lit["sections"] for it in s["items"]}
    lines = ac.dump_lines("st-basil")
    rows = {"auto": [], "span-proportional": [], "file-proportional": []}
    for key, ws in words.items():
        m = mapping[key]
        rec = {"id": key, "item": m["item"], "origin": m["origin"]}
        seq, _ = ac.covered_lines(rec, items[m["item"]], lines, {})
        x = ac.decode(Path(m["audio"]))
        dur = len(x) / ac.SR
        start, end, cands = ac.analyse(x)
        weights = [ac.line_weight(t) for _, _, t in seq]
        preds = {
            "auto": (ac.align(weights, start, end, cands), end),
            "span-proportional": (ac.proportional(weights, start, end), end),
            "file-proportional": (ac.proportional([1.0] * len(seq), 0.0, dur), dur),
        }
        an = anchors(ws, seq)
        line = f"{key}: {len(seq)} lines, {dur:.0f}s, {len(an)} anchors"
        for name, (starts, e) in preds.items():
            es = [err(t, ps, starts, e) for t, ps in an]
            rows[name] += es
            if es:
                line += f" | {name} med {np.median(es):.1f}s in {np.mean(np.array(es) == 0):.0%}"
        print(line)
    print()
    for name, es in rows.items():
        es = np.array(es)
        if len(es):
            print(f"{name:18s} anchors {len(es)}: inside {np.mean(es == 0):.0%}, median {np.median(es):.1f}s, "
                  f"mean {es.mean():.1f}s, within 5s {np.mean(es <= 5):.0%}")


if __name__ == "__main__":
    main()
