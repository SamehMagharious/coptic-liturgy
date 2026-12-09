#!/usr/bin/env python3
"""Draft line cues for recordings in content/audio/<liturgy>.json.

For every recording with cuesSource "auto", estimate when each Coptic line (src/domain/audio/lines.ts,
via tools/audio/dump-lines.mjs) starts, and write the result into its "cues" field. Recordings with
cuesSource "manual" are never touched. Nothing else in the manifest changes.

Method (no speech recognition — chanted Coptic defeats it):
  1. Decode to 16 kHz mono; per 10 ms frame, energy in the voice band (100–1500 Hz), smoothed.
  2. Singing span: first/last sustained run of voice-band energy (skips silent or quiet intros/outros).
  3. Pause candidates: dips in the energy curve (prominence in dB, how long it stays low);
     a candidate's time is where the voice comes back (the next line starts there).
  4. Line weights from the text: vowel letters per word (Coptic in Arabic letters writes its vowels),
     plus a bonus for each line's last word (phrase-final melismas).
  5. Each line gets its share of the singing span by weight; each boundary then moves to the nearest
     pause within reach (≤ 20% of the shorter neighbouring line, ≤ 4 s).
  6. A report rates each recording by seconds of singing per syllable: far above the median, the
     recording may repeat the text or hold extra verses (or simply be a long melismatic tune — the audio
     alone can't tell, so cues still spread over the whole span); far below, it holds less than the text.

Which text blocks a recording covers: all text blocks of its item, except that recordings from a
"Congregation_Responses" / "Deacon_Responses" collection only cover the people's / deacon's blocks. Override per recording in
tools/audio/cue-overrides.json: {"<recording id>": {"blocks": ["b0103", ...], "repeat": 2, "start": 12.5, "end": 140}}
("repeat": the text is sung that many times in a row; "start"/"end": seconds where the covered text
starts/ends, e.g. to time only the first pass of a recording that then repeats or adds verses).

Usage:
  python3 tools/audio/auto_cues.py [--manifest content/audio/st-basil.json] [--only ID ...] [--dry-run] [-v]
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
SR = 16000
HOP = 160  # 10 ms
WIN = 512

# ---------------------------------------------------------------- text


VOWELS = set("اآأإىيوؤئة")


def word_weight(w: str) -> float:
    v = sum(1 for ch in w if ch in VOWELS)
    return max(1.0, float(v))


FINAL_BONUS = 2.0  # syllables added for the phrase-final melisma of each line


def line_weight(line: str) -> float:
    words = [w for w in re.split(r"\s+", line.strip()) if w]
    if not words:
        return 1.0
    return sum(word_weight(w) for w in words) + FINAL_BONUS


def dump_lines(liturgy: str) -> dict:
    out = subprocess.run(
        ["node", str(ROOT / "tools/audio/dump-lines.mjs"), liturgy],
        capture_output=True, text=True, check=True, cwd=ROOT,
    ).stdout
    return json.loads(out)


def load_liturgy(liturgy: str) -> dict:
    return json.loads((ROOT / f"content/liturgies/{liturgy}.json").read_text())


# ---------------------------------------------------------------- audio


def decode(path: Path) -> np.ndarray:
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
        capture_output=True, check=True,
    ).stdout
    return np.frombuffer(raw, np.float32)


def voice_db(x: np.ndarray) -> np.ndarray:
    """Voice-band energy (dB) per 10 ms frame."""
    if len(x) < WIN:
        x = np.pad(x, (0, WIN - len(x)))
    frames = np.lib.stride_tricks.sliding_window_view(x, WIN)[::HOP]
    spec = np.abs(np.fft.rfft(frames * np.hanning(WIN), axis=1)) ** 2
    f = np.fft.rfftfreq(WIN, 1 / SR)
    band = spec[:, (f >= 100) & (f <= 1500)].sum(1)
    return 10 * np.log10(band + 1e-10)


def smooth(v: np.ndarray, n: int) -> np.ndarray:
    if n <= 1:
        return v
    k = np.ones(n) / n
    return np.convolve(np.pad(v, (n // 2, n - 1 - n // 2), mode="edge"), k, mode="valid")


def runs(mask: np.ndarray):
    """(start, end) index pairs of True runs."""
    d = np.diff(np.concatenate([[0], mask.astype(np.int8), [0]]))
    return list(zip(np.where(d == 1)[0], np.where(d == -1)[0]))


def analyse(x: np.ndarray):
    db = smooth(voice_db(x), 5)  # 50 ms
    hi = np.percentile(db, 95)
    lo = np.percentile(db, 5)
    # singing span: sustained (>= 0.5 s) runs louder than 18 dB below the loud level
    active = db > max(hi - 18, lo + 6)
    long_runs = [(a, b) for a, b in runs(active) if b - a >= 50]
    if long_runs:
        s_idx, e_idx = long_runs[0][0], long_runs[-1][1]
    else:
        s_idx, e_idx = 0, len(db)

    # pause candidates: dips in a 150 ms-smoothed curve
    sm = smooth(db, 15)
    cands = []  # (time of voice return, strength)
    i = s_idx + 30
    win = 60  # look ±0.6 s for the surrounding level
    while i < e_idx - 30:
        a, b = max(s_idx, i - win), min(e_idx, i + win)
        seg = sm[a:b]
        if sm[i] == seg.min():
            left = sm[a:i].max() if i > a else sm[i]
            right = sm[i:b].max()
            prom = min(left, right) - sm[i]
            if prom >= 4:
                # how long the curve stays within 3 dB of the dip
                floor = sm[i] + 3
                j = i
                while j > a and sm[j] < floor:
                    j -= 1
                k = i
                while k < b - 1 and sm[k] < floor:
                    k += 1
                low_len = (k - j) / 100
                # voice returns where the curve gets halfway back up on the right
                half = sm[i] + prom / 2
                r = i
                while r < b - 1 and sm[r] < half:
                    r += 1
                strength = min(prom / 10, 2.0) * (0.5 + min(low_len, 0.6) / 0.6)
                cands.append((r / 100, strength))
                i = r + 10
                continue
        i += 1
    start = skip_announcement(db, active, s_idx / 100, cands)
    cands = [(t, st) for t, st in cands if t > start + 0.5]
    return start, e_idx / 100, cands


def skip_announcement(db: np.ndarray, active: np.ndarray, start: float, cands) -> float:
    """Many collections open with a spoken title ("لحن ... يقال في ..."). Speech is quieter and more
    jagged than the chant that follows; if the opening before some pause in the first 25 s is clearly
    so, singing starts after that pause."""
    jag = np.abs(db - smooth(db, 50))
    best, best_t = 0.0, start
    for t, _ in cands:
        if not (max(2.0, start + 1) <= t <= 25):
            continue
        g = int(t * 100)
        b, a = slice(int(start * 100), g), slice(g, g + 2000)
        ab, aa = active[b], active[a]
        if ab.sum() < 100 or aa.sum() < 200:
            continue
        score = (np.median(db[a][aa]) - np.median(db[b][ab])) + 3 * (jag[b][ab].mean() - jag[a][aa].mean())
        if score > best:
            best, best_t = score, t
    return best_t if best >= ANNOUNCE_SCORE else start


ANNOUNCE_SCORE = 6.0


# ---------------------------------------------------------------- alignment

SNAP_FRACTION = 0.2  # a boundary may move by this share of the shorter neighbouring line...
SNAP_MAX = 4.0  # ...and at most this many seconds
SNAP_MIN_STRENGTH = 0.3


def align(weights: list[float], start: float, end: float, cands: list[tuple[float, float]]) -> list[float]:
    """Start time of each line: proportional to its weight, then each boundary moved to the nearest
    pause within reach, so the highlight changes where the singer actually breathes.
    (A dynamic-programming fit to pauses was tried and was no more accurate against recognized
    words; pauses in chant also fall inside lines, so they only nudge.)"""
    starts = proportional(weights, start, end)
    out = [starts[0]]
    for i in range(1, len(starts)):
        nxt = starts[i + 1] if i + 1 < len(starts) else end
        reach = min(SNAP_MAX, SNAP_FRACTION * min(starts[i] - starts[i - 1], nxt - starts[i]))
        near = [t for t, st in cands
                if st >= SNAP_MIN_STRENGTH and abs(t - starts[i]) <= reach and t > out[-1] + 0.5]
        out.append(min(near, key=lambda t: abs(t - starts[i])) if near else starts[i])
    return out


def proportional(weights: list[float], start: float, end: float) -> list[float]:
    span = end - start
    acc = np.concatenate([[0], np.cumsum(weights)])[:-1] / sum(weights)
    return [float(start + a * span) for a in acc]


# ---------------------------------------------------------------- per recording


COLLECTION_ROLES = {"Congregation_Responses": "people", "Deacon_Responses": "deacon"}


def collection_role(origin: str):
    """Collections of one role's parts (tasbeha.org 'Congregation Responses', 'Deacon Responses')."""
    for key, role in COLLECTION_ROLES.items():
        if key in origin:
            return role
    return None


def covered_lines(rec: dict, item: dict, lines: dict, overrides: dict):
    """[(block id, line index, text)] in singing order, and the repeat count."""
    ov = overrides.get(rec["id"], {})
    text_blocks = [b for b in item["blocks"] if b["type"] == "text"]
    if "blocks" in ov:
        wanted = set(ov["blocks"])
        chosen = [b for b in text_blocks if b["id"] in wanted]
    elif "roles" in ov:
        chosen = [b for b in text_blocks if b["role"] in ov["roles"]] or text_blocks
    elif (role := collection_role(rec.get("origin") or "")) is not None:
        chosen = [b for b in text_blocks if b["role"] == role] or text_blocks
    else:
        chosen = text_blocks
    by_block = {e["block"]: e["lines"] for e in lines.get(rec["item"], [])}
    seq = [(b["id"], i, ln) for b in chosen for i, ln in enumerate(by_block.get(b["id"], []))]
    return seq, int(ov.get("repeat", 1))


def cues_for(rec: dict, item: dict, lines: dict, overrides: dict, verbose=False):
    seq, repeat = covered_lines(rec, item, lines, overrides)
    if not seq:
        return [], {"start": 0, "end": 0, "lines": 0, "pauses": 0, "sps": 0.0}
    seq = seq * max(1, repeat)
    x = decode(ROOT / "public" / rec["src"])
    start, end, cands = analyse(x)
    weights = [line_weight(t) for _, _, t in seq]
    sps = (end - start) / sum(weights)
    info = {"start": start, "end": end, "lines": len(seq), "pauses": len(cands), "sps": sps,
            "first_pass": None}
    ov = overrides.get(rec["id"], {})
    start, stop = float(ov.get("start", start)), float(ov.get("end", end))
    if "end" in ov:
        info["first_pass"] = stop
    starts = align(weights, start, stop, [c for c in cands if c[0] < stop + 5])
    if verbose:
        print(f"  {rec['id']}: span {start:.1f}–{end:.1f}s, {len(seq)} lines, {len(cands)} pauses, "
              f"{info['sps']:.2f} s/syllable", file=sys.stderr)
    return [{"t": round(t, 2), "block": b, "line": i} for t, (b, i, _) in zip(starts, seq)], info


# Seconds of singing per text syllable. Ordinary responses sit around 1–3; far above that the
# recording most likely repeats the text or holds more verses than the app has.
SPS_HIGH = 2.5


def report(infos: dict):
    if not infos:
        return
    sps = np.array([i["sps"] for i in infos.values()])
    med = float(np.median(sps))
    print(f"{'recording':34s} {'span s':>8s} {'lines':>5s} {'s/syl':>6s}  confidence", file=sys.stderr)
    for rid, i in infos.items():
        r = i["sps"] / med
        if r > 2:
            conf = "low: repeats or extra verses?"
        elif r < 0.25:
            conf = "low: recording shorter than the text?"
        else:
            conf = "ok" if i["sps"] <= SPS_HIGH else "medium"
        if i["lines"] == 1:
            conf = "ok (one line)"
        if i.get("first_pass"):
            conf += f"; text ends at {i['first_pass']:.0f}s (override)"
        print(f"{rid:34s} {i['end'] - i['start']:8.0f} {i['lines']:5d} {i['sps']:6.2f}  {conf}", file=sys.stderr)
    print(f"median {med:.2f} s/syllable", file=sys.stderr)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--manifest", default="content/audio/st-basil.json")
    ap.add_argument("--only", nargs="*", help="recording ids")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("-v", "--verbose", action="store_true")
    a = ap.parse_args()

    mpath = (ROOT / a.manifest) if not os.path.isabs(a.manifest) else Path(a.manifest)
    manifest = json.loads(mpath.read_text())
    liturgy = manifest["liturgy"]
    lit = load_liturgy(liturgy)
    items = {it["id"]: it for s in lit["sections"] for it in s["items"]}
    lines = dump_lines(liturgy)
    ovp = ROOT / "tools/audio/cue-overrides.json"
    overrides = json.loads(ovp.read_text()) if ovp.exists() else {}

    results, infos = {}, {}
    for rec in manifest["recordings"]:
        if rec.get("cuesSource") != "auto":
            continue
        if a.only and rec["id"] not in a.only:
            continue
        item = items.get(rec["item"])
        if not item or not (ROOT / "public" / rec["src"]).exists():
            print(f"skip {rec['id']}: missing item or audio", file=sys.stderr)
            continue
        results[rec["id"]], infos[rec["id"]] = cues_for(rec, item, lines, overrides, a.verbose)
    report(infos)

    if a.dry_run:
        json.dump(results, sys.stdout, ensure_ascii=False, indent=1)
        print()
        return
    # re-read just before writing: someone may have edited the manifest meanwhile
    text = mpath.read_text()
    manifest = json.loads(text)
    for rec in manifest["recordings"]:
        if rec["id"] in results and rec.get("cuesSource") == "auto":
            rec["cues"] = results[rec["id"]]
    out = json.dumps(manifest, ensure_ascii=False, indent=1)
    if text.endswith("\n"):
        out += "\n"
    mpath.write_text(out)
    print(f"wrote {len(results)} recordings to {mpath.relative_to(ROOT)}", file=sys.stderr)


if __name__ == "__main__":
    main()
