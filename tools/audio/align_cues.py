#!/usr/bin/env python3
"""Line cues by forced alignment: the recording's audio against the item's Coptic text.

Model: Meta's MMS multilingual forced aligner (the weights behind torchaudio's MMS_FA bundle, a
wav2vec2 CTC model over 27 Latin letters, trained on 1,100+ languages):
  https://dl.fbaipublicfiles.com/mms/torchaudio/ctc_alignment_mling_uroman/model.pt
  (pass --model or set MMS_FA_MODEL; ~1.2 GB; needs `torch` and `torchaudio` from PyPI)

How:
  1. The Coptic text (written in Arabic letters, `copAr`) is romanized letter by letter
     (طاى شوري → "tai shuri").
  2. The model gives, every 20 ms, how likely each letter (or "nothing new", the CTC blank) is.
  3. Viterbi finds the best way to lay the text's letters over the recording in order. Between
     lines (and before the first / after the last) a "*" token may absorb audio that isn't in the
     text: a spoken title, cymbals, repeated or extra verses.
  4. A line starts where its first letter is first heard.

Per-recording settings (shared with auto_cues.py) in tools/audio/cue-overrides.json:
  blocks / roles (which text the recording sings), repeat, start / end.

Usage:
  python3 tools/audio/align_cues.py [--only ID ...] [--dry-run] [-v]
Only recordings with cuesSource "auto" change; "manual" ones are never touched. Recordings whose
alignment looks unreliable keep the auto_cues.py estimate (listed in the report).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import auto_cues as ac  # noqa: E402

ROOT = ac.ROOT
SR = 16000
FPS = 50  # wav2vec2 frame rate (20 ms)
DEFAULT_MODEL = os.environ.get("MMS_FA_MODEL", str(Path.home() / ".cache/mms/model.pt"))

# Model output columns: <blank> <pad> </s> <unk> then the letters; pad/</s>/<unk> are dropped
# (as torchaudio's MMS_FA bundle does).
LETTERS = "aienoutsrmkldghybpwcvjzf'qx"  # order in dictionary.txt
VOCAB = {c: i + 1 for i, c in enumerate(LETTERS)}  # 0 = blank
STAR = len(VOCAB) + 1

# Arabic letters as used for Coptic (قبطي معرب) → Latin, the way the cantor sings them.
ROMAN = {
    "ا": "a", "أ": "a", "آ": "a", "إ": "e", "ء": "", "ئ": "i", "ؤ": "o", "ى": "i", "ي": "i", "و": "o",
    "ة": "a", "ع": "a",
    "ب": "b", "پ": "p", "ت": "t", "ث": "th", "ج": "g", "ح": "h", "خ": "kh", "د": "d", "ذ": "z",
    "ر": "r", "ز": "z", "س": "s", "ش": "sh", "ص": "s", "ض": "d", "ط": "t", "ظ": "z", "غ": "gh",
    "ف": "f", "ڤ": "v", "ق": "k", "ك": "k", "ل": "l", "م": "m", "ن": "n", "ه": "h",
}


def romanize(text: str) -> str:
    out = []
    for ch in text:
        if ch in ROMAN:
            out.append(ROMAN[ch])
        elif ch.isspace():
            out.append(" ")
    s = "".join(out)
    s = re.sub(r"oo+", "o", s)  # وو
    s = re.sub(r"ii+", "i", s)
    return re.sub(r"\s+", " ", s).strip()


def tokens(line: str) -> list[int]:
    return [VOCAB[c] for c in romanize(line) if c in VOCAB]


# ---------------------------------------------------------------- model

_model = None


def load_model(path: str):
    global _model
    if _model is None:
        import torch
        from torchaudio.models import wav2vec2_model

        m = wav2vec2_model(
            extractor_mode="layer_norm", extractor_conv_layer_config=None, extractor_conv_bias=True,
            encoder_embed_dim=1024, encoder_projection_dropout=0.0, encoder_pos_conv_kernel=128,
            encoder_pos_conv_groups=16, encoder_num_layers=24, encoder_num_heads=16,
            encoder_attention_dropout=0.0, encoder_ff_interm_features=4096, encoder_ff_interm_dropout=0.0,
            encoder_dropout=0.0, encoder_layer_norm_first=True, encoder_layer_drop=0.0, aux_num_out=31)
        m.load_state_dict(torch.load(path, map_location="cpu", weights_only=True))
        _model = m.eval()
    return _model


CHUNK, CTX = 30.0, 2.0  # seconds per model call, extra context on each side


def emissions(x: np.ndarray, model_path: str) -> np.ndarray:
    """(frames, 28) log-probabilities: blank + 27 letters."""
    import torch

    m = load_model(model_path)
    n = len(x)
    step, ctx = int(CHUNK * SR), int(CTX * SR)
    outs = []
    with torch.inference_mode():
        for a in range(0, n, step):
            lo, hi = max(0, a - ctx), min(n, a + step + ctx)
            w = torch.from_numpy(x[lo:hi].copy())[None]
            w = torch.nn.functional.layer_norm(w, w.shape)
            e, _ = m(w)
            e = e[0].numpy()
            e = np.concatenate([e[:, :1], e[:, 4:]], axis=1)
            e = e - np.logaddexp.reduce(e, axis=1, keepdims=True)
            f0 = int(round((a - lo) / SR * FPS))
            f1 = f0 + int(round((min(a + step, n) - a) / SR * FPS))
            outs.append(e[f0:min(f1, len(e))])
    return np.concatenate(outs)


# ---------------------------------------------------------------- alignment

def viterbi(em: np.ndarray, seq: list[list[int]], star: float):
    """CTC Viterbi over:  * line0 * line1 * ... lineN *  (each * = 'audio not in the text').
    Returns per line (first frame, mean log-prob of its letters)."""
    # Extended label sequence with blanks; remember which line each label belongs to.
    labels, owner = [0, STAR, 0], [-1, -2, -1]
    for li, toks in enumerate(seq):
        for tk in toks:
            labels += [tk, 0]
            owner += [li, -1]
        labels += [STAR, 0]
        owner += [-2, -1]
    labels, owner = np.array(labels), np.array(owner)
    S, T = len(labels), len(em)
    emx = np.concatenate([em, np.full((T, 1), star)], axis=1)
    # CTC skip (s-2 → s) allowed when label[s] is not blank and differs from label[s-2]
    skip = np.zeros(S, bool)
    skip[2:] = (labels[2:] != 0) & (labels[2:] != labels[:-2])
    NEG = -1e30
    score = np.full(S, NEG)
    score[0] = emx[0, labels[0]]
    score[1] = emx[0, labels[1]]
    back = np.zeros((T, S), np.int8)
    for t in range(1, T):
        s0 = score
        s1 = np.concatenate([[NEG], score[:-1]])
        s2 = np.where(skip, np.concatenate([[NEG, NEG], score[:-2]]), NEG)
        stack = np.stack([s0, s1, s2])
        arg = stack.argmax(0)
        score = stack[arg, np.arange(S)] + emx[t, labels]
        back[t] = arg
    s = S - 1 if score[S - 1] >= score[S - 2] else S - 2
    path = np.empty(T, np.int64)
    for t in range(T - 1, -1, -1):
        path[t] = s
        s -= int(back[t, s])
    n = len(seq)
    letters = [[] for _ in range(n)]  # per line: (first frame, log-prob) of each aligned letter
    prev = -1
    for t, st in enumerate(path):
        o = owner[st]
        if o >= 0 and st != prev:
            letters[o].append((t, float(em[t, labels[st]])))
        prev = st
    return letters


def line_start(letters, rule: str) -> int:
    """Frame where a line starts, from its aligned letters."""
    if rule == "first" or not letters:
        return letters[0][0] if letters else 0
    good = [f for f, lp in letters if lp > CONFIDENT]
    return good[0] if good else letters[0][0]


CONFIDENT = -2.0


CACHE_DIR = None  # set by --cache: keep model outputs (float32 .npy) to re-run cheaply


def cached_emissions(rec, x, model_path):
    if CACHE_DIR:
        f = Path(CACHE_DIR) / f"{rec['id']}.{rec.get('bytes', 0)}.npy"
        if f.exists():
            return np.load(f)
    em = emissions(x, model_path)
    if CACHE_DIR:
        Path(CACHE_DIR).mkdir(parents=True, exist_ok=True)
        np.save(f, em.astype(np.float32))
    return em


STAR_SCORE = -2.0  # log-prob per frame of "audio not in the text"; tuned on the anchor set
FALLBACK_MARGIN = 0.15  # text fits no better than shuffled → not the sung text; keep auto_cues estimate
LOW_MARGIN = 0.5  # aligned, but flagged as low confidence in the report


def pass_lines(rec, item, lines, overrides, lang):
    """[(block, line, text, lang)] for one pass of the recording's text in Coptic or Arabic."""
    seq, _ = ac.covered_lines(rec, item, lines, overrides)
    if lang == "cop":
        return [(b, i, t, "cop") for b, i, t in seq]
    ar = {e["block"]: e["ar"] for e in lines.get(rec["item"], [])}
    blocks = list(dict.fromkeys(b for b, _, _ in seq))
    return [(b, i, t, "ar") for b in blocks for i, t in enumerate(ar.get(b, []))]


ACCEPT = 0.5  # a further pass is kept when its text fits this much better than shuffled letters
MAX_PASSES = 4


def _fit(em, passes, star):
    """Align the passes back to back; per-pass margin (real vs shuffled letters) and line letters."""
    seq = [ln for p in passes for ln in p]
    toks = [tokens(t) or [VOCAB["a"]] for _, _, t, _ in seq]
    letters = viterbi(em, toks, star)
    rng = np.random.default_rng(1)
    shuffled = viterbi(em, [list(rng.permutation(t)) for t in toks], star)
    margins, k = [], 0
    for p in passes:
        own = [lp for L in letters[k:k + len(p)] for _, lp in L]
        base = [lp for L in shuffled[k:k + len(p)] for _, lp in L]
        margins.append(float(np.mean(own) - np.mean(base)) if own and base else -9.0)
        k += len(p)
    return seq, letters, margins


def align_recording(rec, item, lines, overrides, model_path, star=STAR_SCORE, em=None, rule="first", langs=None):
    """Cues for one recording. Cantors often sing a hymn more than once — e.g. in Coptic, then in
    Arabic — so passes are added one at a time (Coptic or Arabic, whichever fits better) while
    each new pass clearly fits the audio. `langs` forces a pass sequence, e.g. ["cop", "ar"]."""
    ov = overrides.get(rec["id"], {})
    passes_text = {lang: pass_lines(rec, item, lines, overrides, lang) for lang in ("cop", "ar")}
    if not passes_text["cop"]:
        return [], {"conf": None}
    x = ac.decode(ROOT / "public" / rec["src"])
    # Skip the spoken title ("لحن تي شوري يقال ...") — it names the hymn, so its words would
    # otherwise match the first line. auto_cues finds where the singing starts.
    t0 = float(ov["start"]) if "start" in ov else max(0.0, ac.analyse(x)[0] - 1.0)
    a = int(t0 * FPS)
    if em is None:
        em = cached_emissions(rec, x, model_path)
    b = int(float(ov["end"]) * FPS) if "end" in ov else len(em)
    win = em[a:b]

    if langs or ov.get("langs"):
        order = list(langs or ov["langs"])
        seq, letters, margins = _fit(win, [passes_text[l] for l in order], star)
    else:
        order, best = [], None
        cand_first = ["cop"] if ov.get("repeat") else ["cop", "ar"]
        for _ in range(MAX_PASSES):
            trials = []
            for lang in (cand_first if not order else ("cop", "ar")):
                if not passes_text[lang]:
                    continue
                o = order + [lang]
                r = _fit(win, [passes_text[l] for l in o], star)
                trials.append((r[2][-1], o, r))
            if not trials:
                break
            m, o, r = max(trials, key=lambda z: z[0])
            if not order:  # the app's text is the Coptic: start with it whenever it fits
                cop = [z for z in trials if z[1] == ["cop"]]
                if cop and cop[0][0] >= ACCEPT:
                    m, o, r = cop[0]
            if order and (m < ACCEPT or min(r[2][:-1]) < ACCEPT * 0.8):
                break
            order, best = o, r
        seq, letters, margins = best
    starts = [(a + line_start(L, rule)) / FPS for L in letters]
    for i in range(1, len(starts)):  # strictly increasing
        starts[i] = max(starts[i], starts[i - 1] + 0.2)
    cues = []
    for t, (bl, i, _, lang) in zip(starts, seq):
        c = {"t": round(t, 2), "block": bl, "line": i}
        if lang == "ar":
            c["lang"] = "ar"
        cues.append(c)
    lp = float(np.mean([lp for L in letters for _, lp in L]))
    return cues, {"conf": margins[0], "margins": margins, "passes": order, "lp": lp, "lines": len(seq)}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--manifest", default="content/audio/st-basil.json")
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--cache", help="directory to keep model outputs between runs")
    ap.add_argument("-v", "--verbose", action="store_true")
    a = ap.parse_args()
    global CACHE_DIR
    CACHE_DIR = a.cache
    mpath = ROOT / a.manifest
    manifest = json.loads(mpath.read_text())
    liturgy = manifest["liturgy"]
    lit = ac.load_liturgy(liturgy)
    items = {it["id"]: it for s in lit["sections"] for it in s["items"]}
    lines = ac.dump_lines(liturgy)
    ovp = ROOT / "tools/audio/cue-overrides.json"
    overrides = json.loads(ovp.read_text()) if ovp.exists() else {}

    results, report = {}, []
    for rec in manifest["recordings"]:
        if rec.get("cuesSource") != "auto" or (a.only and rec["id"] not in a.only):
            continue
        item = items[rec["item"]]
        cues, info = align_recording(rec, item, lines, overrides, a.model)
        ok = info["conf"] is not None and info["conf"] >= FALLBACK_MARGIN
        if not ok:
            cues, _ = ac.cues_for(rec, item, lines, overrides)
        results[rec["id"]] = cues
        report.append((rec["id"], info, ok))
        if a.verbose:
            print(f"{rec['id']:32s} margin {info['conf']:6.2f}  {'+'.join(info.get('passes') or [])}  {'aligned' if ok else 'FALLBACK auto'}",
                  file=sys.stderr, flush=True)

    print("\nrecording                        lines  margin  letter-lp  result", file=sys.stderr)
    for rid, info, ok in report:
        c = info["conf"]
        res = "fallback (auto_cues)" if not ok else ("aligned, LOW confidence" if c < LOW_MARGIN else "aligned")
        passes = "+".join(info.get("passes") or [])
        ms = " ".join(f"{m:.2f}" for m in info.get("margins") or [])
        print(f"{rid:32s} {info.get('lines', 0):5d}  {c if c is not None else float('nan'):6.2f}  "
              f"{info.get('lp', float('nan')):9.2f}  {res}  passes {passes} [{ms}]", file=sys.stderr)

    if a.dry_run:
        json.dump(results, sys.stdout, ensure_ascii=False, indent=1)
        return
    text = mpath.read_text()
    manifest = json.loads(text)
    for rec in manifest["recordings"]:
        if rec["id"] in results and rec.get("cuesSource") == "auto":
            rec["cues"] = results[rec["id"]]
    out = json.dumps(manifest, ensure_ascii=False, indent=1)
    mpath.write_text(out + ("\n" if text.endswith("\n") else ""))
    print(f"wrote {len(results)} recordings", file=sys.stderr)


if __name__ == "__main__":
    main()
