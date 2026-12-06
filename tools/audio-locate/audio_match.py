"""Direct audio matching of liturgy clips against reference recordings (no speech recognition).

Two methods:
  shazam : landmark fingerprints (pairs of spectral peaks), the technique Shazam uses.
           Finds the *same recording*; expected to fail across different singers.
  melody : chroma (pitch-class) features, compared with subsequence DTW over all 12 key
           shifts, so the same tune matches when sung in another key or tempo.

Usage: python3 audio_match.py <cache_dir> <queries: rec[,rec]> <refs: rec> [method]
Clips: 20 s at the same times as the transcripts (5 s + 40 s steps) of each query track.
Correct when the best reference track covers any of the query track's liturgy parts.
"""
import json
import os
import subprocess
import sys
from collections import Counter, defaultdict

import numpy as np
import librosa
from scipy.ndimage import maximum_filter

sys.path.insert(0, os.path.dirname(__file__))
from labels import LABELS  # noqa: E402

AUDIO = os.environ.get("AUDIO_DIR", "audio")
SR = 11025
WIN, STEP, FIRST = 20.0, 40.0, 5.0


def load(rec, track):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", os.path.join(AUDIO, rec, track), "-f", "s16le", "-ac", "1",
                          "-ar", str(SR), "-"], check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768


def tracks(rec):
    return sorted(t for (r, t) in LABELS if r == rec)


# ---------------------------------------------------------------- features (cached)
def chroma(y):
    c = librosa.feature.chroma_cens(y=y, sr=SR, hop_length=2048)  # ~5.4 frames/s
    return c.astype(np.float32)


def peaks(y):
    S = np.abs(librosa.stft(y, n_fft=1024, hop_length=512))
    L = librosa.amplitude_to_db(S, ref=np.max)
    mx = maximum_filter(L, size=(15, 15))
    f, t = np.nonzero((L == mx) & (L > -45))
    return sorted(zip(t.tolist(), f.tolist()))  # (frame, bin), ~21.5 frames/s


def cached(cache, rec, track, kind, fn):
    path = os.path.join(cache, f"{rec}__{track}__{kind}.npy")
    if os.path.exists(path):
        return np.load(path, allow_pickle=True)
    v = fn(load(rec, track))
    np.save(path, np.array(v, dtype=object) if kind == "peaks" else v, allow_pickle=True)
    return np.load(path, allow_pickle=True)


# ---------------------------------------------------------------- shazam-style
def hashes(pk, fan=5, dt_max=40):
    out = []
    for i, (t1, f1) in enumerate(pk):
        n = 0
        for t2, f2 in pk[i + 1:]:
            dt = t2 - t1
            if dt <= 0:
                continue
            if dt > dt_max:
                break
            out.append(((f1, f2, dt), t1))
            n += 1
            if n >= fan:
                break
    return out


def shazam_index(cache, rec):
    idx = defaultdict(list)
    for tr in tracks(rec):
        for h, t in hashes([tuple(x) for x in cached(cache, rec, tr, "peaks", peaks)]):
            idx[h].append((tr, t))
    return idx


def shazam_query(idx, pk):
    votes = Counter()
    for h, t in hashes(pk):
        for tr, tref in idx.get(h, ()):
            votes[(tr, tref - t)] += 1
    if not votes:
        return None, 0
    (tr, _), n = votes.most_common(1)[0]
    return tr, n


# ---------------------------------------------------------------- melody
def melody_query(refs, q):
    best, best_cost = None, 1e9
    for tr, R in refs.items():
        for k in range(12):
            Rk = np.roll(R, k, axis=0)
            D, _ = librosa.sequence.dtw(X=q, Y=Rk, subseq=True, metric="cosine")
            cost = D[-1, :].min() / q.shape[1]
            if cost < best_cost:
                best, best_cost = tr, cost
    return best, best_cost


def main():
    cache, qrecs, rrec = sys.argv[1], sys.argv[2].split(","), sys.argv[3]
    method = sys.argv[4] if len(sys.argv) > 4 else "melody"
    os.makedirs(cache, exist_ok=True)
    only = set(json.load(open(sys.argv[5]))) if len(sys.argv) > 5 else None  # optional clip filter
    if method == "shazam":
        idx = shazam_index(cache, rrec)
    else:
        refs = {tr: cached(cache, rrec, tr, "chroma", chroma) for tr in tracks(rrec) if LABELS[(rrec, tr)][0]}
    fps_c, fps_p = SR / 2048, SR / 512
    n = ok = 0
    chance = 0.0
    rows = []
    for qrec in qrecs:
        for tr in tracks(qrec):
            labels, _ = LABELS[(qrec, tr)]
            if not labels:
                continue
            y_len = None
            C = cached(cache, qrec, tr, "chroma", chroma) if method == "melody" else None
            P = [tuple(x) for x in cached(cache, qrec, tr, "peaks", peaks)] if method == "shazam" else None
            dur = (C.shape[1] / fps_c) if C is not None else (P[-1][0] / fps_p if P else 0)
            start = FIRST
            while start + WIN <= dur:
                key = f"{qrec}|{tr}|{start}"
                if only is None or key in only:
                    if method == "melody":
                        q = C[:, int(start * fps_c): int((start + WIN) * fps_c)]
                        pred, cost = melody_query(refs, q)
                    else:
                        a, b = start * fps_p, (start + WIN) * fps_p
                        pk = [(t - int(a), f) for t, f in P if a <= t < b]
                        pred, cost = shazam_query(idx, pk)
                    good = pred is not None and bool(set(LABELS[(rrec, pred)][0]) & set(labels))
                    reftracks = [t for t in tracks(rrec) if LABELS[(rrec, t)][0]]
                    chance += sum(bool(set(LABELS[(rrec, t)][0]) & set(labels)) for t in reftracks) / len(reftracks)
                    n += 1
                    ok += good
                    rows.append((qrec, tr[:28], int(start), (pred or "-")[:28], round(float(cost), 3), good))
                start += STEP
    for r in rows:
        print("  ", *r)
    print(f"{method}: queries from {qrecs} vs references {rrec}: {ok}/{n} = {ok/max(1,n):.0%}   (chance {chance/max(1,n):.0%})")


if __name__ == "__main__":
    main()
