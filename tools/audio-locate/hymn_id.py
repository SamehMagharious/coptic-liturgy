"""Hymn recognition across cantors ("Shazam for Coptic hymns").

Library: every recording of each hymn by the OTHER cantors (leave-one-cantor-out).
Query: clips of N seconds from one cantor's recording.
Methods: melody (chroma + subsequence DTW, key- and tempo-tolerant) and shazam (landmark hashes).
Scenarios: whole library (22 hymns) and 'nearby' (only hymns within ±3 places in the liturgy
of the true one, which is what the app knows when it is following along).

Usage: python3 hymn_id.py <method> <clip_seconds> [max_clips_per_recording]
"""
import glob
import os
import sys
from collections import defaultdict

import numpy as np
import librosa

sys.path.insert(0, os.path.dirname(__file__))
from audio_match import SR, chroma, peaks, hashes, shazam_query  # noqa: E402
from hymn_set import HYMNS  # noqa: E402

HYM = os.environ.get("HYMN_DIR", "hymns")
CACHE = os.environ.get("FEAT_CACHE", "featcache")
FPS_C, FPS_P = SR / 2048, SR / 512
ORDER = list(HYMNS)  # dict order follows the liturgy


def load_file(path):
    import subprocess
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "s16le", "-ac", "1", "-ar", str(SR), "-"],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768


HOP_P = 1024  # pitch frames: ~10.8 per second


def pitch(y):
    """Melody contour in semitones, unvoiced gaps filled, smoothed against ornaments."""
    from scipy.ndimage import median_filter
    f0 = librosa.yin(y, fmin=70, fmax=700, sr=SR, frame_length=2048, hop_length=HOP_P)
    rms = librosa.feature.rms(y=y, frame_length=2048, hop_length=HOP_P)[0][: len(f0)]
    ok = (rms > 0.25 * np.median(rms[rms > 0])) & (f0 > 72) & (f0 < 690)
    st = 12 * np.log2(np.maximum(f0, 1) / 55.0)
    idx = np.where(ok)[0]
    if len(idx) < 2:
        return np.zeros((1, len(f0)), dtype=np.float32)
    st = np.interp(np.arange(len(st)), idx, st[idx])
    st = median_filter(st, size=5)
    return st[None, :].astype(np.float32)


def feat(path, kind):
    c = os.path.join(CACHE, "hymn__" + os.path.basename(path) + "__" + kind + ".npy")
    if not os.path.exists(c):
        y = load_file(path)
        v = chroma(y) if kind == "chroma" else pitch(y) if kind == "pitch" else np.array(peaks(y), dtype=object)
        np.save(c, v, allow_pickle=True)
    return np.load(c, allow_pickle=True)


def best_shifts(q, r, k=3):
    a, b = q.mean(axis=1), r.mean(axis=1)
    sc = [float(np.dot(a, np.roll(b, s))) for s in range(12)]
    return sorted(range(12), key=lambda s: -sc[s])[:k]


def pitch_cost(q, r):
    """Subsequence DTW on contours with the key removed (median-centred), ±2 semitone search."""
    q0 = q - np.median(q)
    r0 = r - np.median(r)
    best = 1e9
    for sh in (-2, -1, 0, 1, 2):
        D, _ = librosa.sequence.dtw(X=q0, Y=r0 + sh, subseq=True, metric="cityblock")
        best = min(best, D[-1, :].min() / q.shape[1])
    return best


def melody_cost(q, r):
    best = 1e9
    for s in best_shifts(q, r):
        D, _ = librosa.sequence.dtw(X=q, Y=np.roll(r, s, axis=0), subseq=True, metric="cosine")
        best = min(best, D[-1, :].min() / q.shape[1])
    return best


def main():
    method = sys.argv[1]
    clip = float(sys.argv[2])
    max_clips = int(sys.argv[3]) if len(sys.argv) > 3 else 4
    files = sorted(glob.glob(os.path.join(HYM, "*.mp3")))
    meta = [(f, *os.path.basename(f)[:-4].split("__")) for f in files]  # (path, hymn, cantor)
    res = defaultdict(lambda: [0, 0])
    for path, hymn, cantor in meta:
        refs = [(p, h) for p, h, c in meta if (c != cantor) or os.environ.get("SELF")]
        if not any(h == hymn for _, h in refs):
            continue
        if method == "melody":
            Q = feat(path, "chroma")
            dur = Q.shape[1] / FPS_C
        elif method == "pitch":
            Q = feat(path, "pitch")
            dur = Q.shape[1] / (SR / HOP_P)
        else:
            P = [tuple(x) for x in feat(path, "peaks")]
            dur = P[-1][0] / FPS_P if P else 0
        starts = [s for s in np.arange(5, max(5.0, dur - clip) + 0.1, clip)][:max_clips] if dur >= clip + 5 else [0.0]
        for st in starts:
            if method in ("melody", "pitch"):
                fps = FPS_C if method == "melody" else SR / HOP_P
                q = Q[:, int(st * fps): int((st + clip) * fps)]
                costs = defaultdict(lambda: 1e9)
                for p, h in refs:
                    if method == "melody":
                        c = melody_cost(q, feat(p, "chroma"))
                    else:
                        c = pitch_cost(q, feat(p, "pitch"))
                    costs[h] = min(costs[h], c)
                ranked = sorted(costs, key=lambda h: costs[h])
            else:
                a, b = st * FPS_P, (st + clip) * FPS_P
                pk = [(t - int(a), f) for t, f in P if a <= t < b]
                votes = defaultdict(int)
                for p, h in refs:
                    idx = defaultdict(list)
                    for hh, t in hashes([tuple(x) for x in feat(p, "peaks")]):
                        idx[hh].append(("x", t))
                    _, n = shazam_query(idx, pk)
                    votes[h] = max(votes[h], n)
                ranked = sorted(votes, key=lambda h: -votes[h])
            i = ORDER.index(hymn)
            near = set(ORDER[max(0, i - 3): i + 4])
            ranked_near = [h for h in ranked if h in near]
            for scen, rk, n_c in (("all", ranked, len(set(h for _, h in refs))), ("nearby", ranked_near, len(near & set(h for _, h in refs)))):
                res[scen][0] += rk[0] == hymn
                res[scen][1] += 1
                res[scen + "_top3"][0] += hymn in rk[:3]
                res[scen + "_top3"][1] += 1
                res[scen + "_chance"][0] += 1 / max(1, n_c)
                res[scen + "_chance"][1] += 1
            res["per_hymn_" + hymn][0] += ranked[0] == hymn
            res["per_hymn_" + hymn][1] += 1
    print(f"method={method} clip={clip:.0f}s")
    for k in ("all", "all_top3", "all_chance", "nearby", "nearby_top3", "nearby_chance"):
        ok, n = res[k]
        print(f"  {k:14} {ok/n:5.0%}  (n={n})")
    for k, (ok, n) in sorted(res.items()):
        if k.startswith("per_hymn_"):
            print(f"    {k[9:]:20} {ok}/{n}")


if __name__ == "__main__":
    main()
