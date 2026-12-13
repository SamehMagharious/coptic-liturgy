"""Check the merged browser models against the lab path (lab/acoustic/fc.py, en.py) on a 20 s clip."""
import json, sys, wave
import numpy as np, onnxruntime as ort
sys.path.insert(0, "/home/claude/lab/acoustic")
import fc, en

def clip(path="/home/claude/lab/data/a_minasamy.wav", start=600.0, dur=20.0):
    w = wave.open(path); sr = w.getframerate(); w.setpos(int(start * sr))
    x = np.frombuffer(w.readframes(int(dur * sr)), np.int16).astype(np.float32) / 32768
    return x

def merged(mid, x):
    man = json.load(open(f"public/models/{mid}/manifest.json"))
    blob = b"".join(open(f"public/models/{mid}/{p['file']}", "rb").read() for p in man["parts"])
    s = ort.InferenceSession(blob)
    f = fc.features(x)
    return s.run(["logprobs"], {"audio_signal": f[None], "length": np.array([f.shape[1]], np.int64)})[0][0], man

for mid, ref_fn, path in [("fc-ar", fc.log_probs, "/home/claude/lab/data/a_minasamy.wav"), ("en-small", en.log_probs, "/home/claude/lab/data/b_reda.wav")]:
    x = clip(path)
    a, man = merged(mid, x); b = ref_fn(x)
    T = min(len(a), len(b))
    print(mid, a.shape, b.shape, "max|diff|", float(np.abs(a[:T] - b[:T]).max()), "argmax agree", float((a[:T].argmax(1) == b[:T].argmax(1)).mean()), "tokens", len(man["tokens"]))
    ids = a.argmax(1); out, prev = [], 0
    for k in ids:
        if k != prev and k != 0: out.append(man["tokens"][k - 1])
        prev = k
    print("  decode:", "".join(out).replace("▁", " ")[:160])
    print("  lab   :", (fc.greedy(b) if mid == "fc-ar" else en.greedy(b))[:160])
