"""Acoustic locate: CTC local alignment of each clip's MMS emissions against the whole liturgy text.

Per clip (the same 20 s clips as the Whisper experiment), per item: best local-alignment score of
any stretch of the item's text (Arabic + Coptic for Arabic Masses; English + Coptic for the English
Mass). Scores feed the same belief tracker as exp2.py.
"""
import ctypes, json, os, re, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "../../.."))
sys.path.insert(0, os.path.join(ROOT, "tools/audio"))
sys.path.insert(0, os.path.join(HERE, ".."))
import align_cues as A  # romanize / tokens / VOCAB  # noqa: E402

CACHE = "/home/claude/acoustic_cache"
FPS = 50
_lib = ctypes.CDLL(os.path.join(HERE, "libspot.so"))
_lib.spot.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_void_p, ctypes.c_int, ctypes.c_float, ctypes.c_void_p]

LIT = json.load(open(os.path.join(ROOT, "content/liturgies/st-basil.json"), encoding="utf-8"))
EXTRA_EN = json.load(open(os.path.join(ROOT, "content/locate/st-basil.en.json"), encoding="utf-8"))
ORDER = [it["id"] for s in LIT["sections"] for it in s["items"]]


def en_tokens(text):
    return [A.VOCAB[c] for c in re.sub(r"[^a-z']", "", (text or "").lower()) if c in A.VOCAB]


def build(mode):
    """mode 'ar': Arabic + Coptic text; 'en': English (+ extra lines) + Coptic."""
    toks, owner = [], []
    for s in LIT["sections"]:
        for it in s["items"]:
            i = ORDER.index(it["id"])
            seq = []
            for b in it["blocks"]:
                if b["type"] != "text":
                    continue
                seq += A.tokens(b.get("ar", "")) if mode == "ar" else en_tokens(b.get("en"))
                seq += A.tokens(b.get("copAr", ""))
            if mode == "en":
                for l in EXTRA_EN.get(it["id"], []):
                    seq += en_tokens(l)
            toks += seq
            owner += [i] * len(seq)
    return np.array(toks, np.int32), np.array(owner, np.int32)


TEXT = {m: build(m) for m in ("ar", "en")}
MODE = {"ayad": "ar", "hedra": "ar", "english": "en"}


def raw_scores(em, mode, delta):
    toks, owner = TEXT[mode]
    em = np.ascontiguousarray(em, np.float32)
    out = np.empty(len(toks), np.float32)
    _lib.spot(em.ctypes.data, em.shape[0], em.shape[1], toks.ctypes.data, len(toks), float(delta), out.ctypes.data)
    per = np.full(len(ORDER), -1e9, np.float32)
    np.maximum.at(per, owner, out)
    return per


_em = {}


def emissions(kind, rec, track):
    k = (kind, rec, track)
    if k not in _em:
        _em[k] = np.load(f"{CACHE}/{kind}/{rec}/{track}.npy").astype(np.float32)
    return _em[k]


def clip_raw(kind, rec, track, start, win, delta):
    e = emissions(kind, rec, track)
    a, b = int(round(start * FPS)), int(round((start + win) * FPS))
    return raw_scores(e[a:b], MODE[rec], delta)
