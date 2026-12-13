"""Compute raw per-item acoustic scores for every transcript clip; cache to npz.
python3 run_raw.py KIND REC WIN DELTA [DELTA...]"""
import json, os, sys, time
import numpy as np
from acoustic import clip_raw, ORDER, HERE
kind, rec, win = sys.argv[1], sys.argv[2], float(sys.argv[3])
deltas = [float(x) for x in sys.argv[4:]]
rows = []
for p in ("transcripts-whisper-small.jsonl", "transcripts-whisper-small-en.jsonl"):
    for l in open(os.path.join(HERE, "..", p), encoding="utf-8"):
        r = json.loads(l)
        if r["rec"] == rec and os.path.exists(f"/home/claude/acoustic_cache/{kind}/{rec}/{r['track']}.npy"):
            rows.append(r)
rows.sort(key=lambda r: (r["track"], r["start"]))
os.makedirs("/home/claude/acoustic_cache/raw", exist_ok=True)
for d in deltas:
    dst = f"/home/claude/acoustic_cache/raw/{kind}_{rec}_w{win:g}_d{d:g}.npy"
    keys = [f"{r['track']}|{r['start']}" for r in rows]
    if os.path.exists(dst) and json.load(open(dst + ".keys.json")) == keys:
        continue
    t = time.time()
    M = np.stack([clip_raw(kind, rec, r["track"], r["start"], win, d) for r in rows])
    np.save(dst, M)
    json.dump(keys, open(dst + ".keys.json", "w"))
    print(kind, rec, win, d, M.shape, f"{time.time()-t:.1f}s", flush=True)
