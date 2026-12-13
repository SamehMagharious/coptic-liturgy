"""Cache MMS CTC emissions (log-probs, 50 fps, blank + 27 letters) for the full-liturgy recordings.
python3 emit.py q8|fp32 rec [rec...]"""
import os, sys, subprocess, numpy as np, torch
sys.path.insert(0, "/home/claude/coptic-liturgy/tools/audio")
import align_cues as A
AUDIO = "/home/claude/asr/audio"
OUT = "/home/claude/acoustic_cache"
kind, items = sys.argv[1], sys.argv[2:]  # items: rec or rec/track-prefix
m = A.load_model("/home/claude/mms/model.pt")
if kind == "q8":
    A._model = torch.ao.quantization.quantize_dynamic(m, {torch.nn.Linear}, dtype=torch.qint8)
    del m
    import gc, ctypes; gc.collect(); ctypes.CDLL('libc.so.6').malloc_trim(0)
jobs = []
for it in items:
    rec, _, pre = it.partition("/")
    jobs += [(rec, f) for f in sorted(os.listdir(f"{AUDIO}/{rec}")) if f.startswith(pre)]
for rec, f in jobs:
        os.makedirs(f"{OUT}/{kind}/{rec}", exist_ok=True)
        dst = f"{OUT}/{kind}/{rec}/{f}.npy"
        if os.path.exists(dst):
            continue
        raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", f"{AUDIO}/{rec}/{f}", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"])
        x = np.frombuffer(raw, np.float32)
        e = A.emissions(x, "/home/claude/mms/model.pt")
        np.save(dst, e.astype(np.float16))
        print(kind, rec, f, e.shape, flush=True)
