"""Transcribe sampled windows of each liturgy track with an open-source Arabic ASR model.

Usage: python3 transcribe.py <tracks.txt> <audio_dir> <out.jsonl> [model] [window_s] [step_s] [lang] [first_start_s]
Stand-in for the phone's built-in recognizer: Whisper `small`, language=ar, greedy, no fallback.
Resumable: windows already in out.jsonl are skipped.
"""
import json
import os
import subprocess
import sys

import numpy as np
from faster_whisper import WhisperModel

tracks_path, audio_dir, out_path = sys.argv[1:4]
size = sys.argv[4] if len(sys.argv) > 4 else "small"
WIN = float(sys.argv[5]) if len(sys.argv) > 5 else 20.0
STEP = float(sys.argv[6]) if len(sys.argv) > 6 else 40.0
LANG = sys.argv[7] if len(sys.argv) > 7 else "ar"
FIRST = float(sys.argv[8]) if len(sys.argv) > 8 else 5.0
SR = 16000

done = set()
if os.path.exists(out_path):
    for line in open(out_path, encoding="utf-8"):
        r = json.loads(line)
        done.add((r["rec"], r["track"], r["start"]))

model = WhisperModel(size, device="cpu", compute_type="int8", cpu_threads=2)


def load(path):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-f", "s16le", "-ac", "1", "-ar", str(SR), "-"],
        check=True, capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768


with open(out_path, "a", encoding="utf-8") as out:
    for line in open(tracks_path, encoding="utf-8"):
        rec, path = line.split(maxsplit=1)
        track = os.path.basename(path.strip())
        audio = load(os.path.join(audio_dir, rec, track))
        dur = len(audio) / SR
        start = FIRST
        while start + WIN <= dur:
            key = (rec, track, start)
            if key not in done:
                seg = audio[int(start * SR): int((start + WIN) * SR)]
                segs, _ = model.transcribe(seg, language=LANG, beam_size=1, temperature=0.0,
                                           condition_on_previous_text=False, without_timestamps=True)
                text = " ".join(s.text.strip() for s in segs)
                out.write(json.dumps({"rec": rec, "track": track, "start": start, "lang": LANG, "text": text}, ensure_ascii=False) + "\n")
                out.flush()
            start += STEP
        print("done", rec, track, flush=True)
