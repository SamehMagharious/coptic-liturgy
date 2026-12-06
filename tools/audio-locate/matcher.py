"""Loose sound matcher: recognizer text -> most likely liturgy item.

Normalisation is a line-by-line port of src/domain/search.ts (normalizeLight + skeleton),
so results carry over to the TypeScript implementation.
Scoring: IDF-weighted overlap of consonant trigrams between the heard text and each
block's Arabic and Coptic-Arabic text; an item scores as its best block.
"""
import json
import math
import re
import unicodedata

TASHKEEL = re.compile(r"[ً-ٰٟۖ-ۭـ]")
LIGHT = {"أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ة": "ه", "ؤ": "و", "ئ": "ي", "ء": "",
         "ڤ": "ف", "چ": "ج", "پ": "ب", "گ": "ك", "ک": "ك", "ی": "ي"}
SKEL = {"ق": "ف", "ط": "ت", "ص": "س", "ض": "د", "ظ": "ز", "ذ": "ز", "ث": "س", "غ": "ج"}
VOWELS = set("اويه")


def light(s: str) -> str:
    out = []
    last_space = True
    for c in s:
        if TASHKEEL.match(c):
            continue
        c = c.lower()
        c = LIGHT.get(c, c)
        if not c:
            continue
        if not (c.isalnum()):
            if last_space:
                continue
            c, last_space = " ", True
        else:
            last_space = False
        out.append(c)
    return "".join(out).strip()


EXTRA_FOLD = {}  # set by experiments: additional sound classes
EXTRA_VOWELS = set()


def skeleton(s: str) -> str:
    out = []
    new_word = True
    for c in light(s):
        if c == " ":
            new_word = True
            continue
        if c in VOWELS or c in EXTRA_VOWELS:
            continue
        c = SKEL.get(c, c)
        c = EXTRA_FOLD.get(c, c)
        if out and out[-1] == c and not new_word:
            continue
        out.append(c)
        new_word = False
    return "".join(out)


LATIN = re.compile(r"[a-z]")


def grams(s: str, n: int = 3) -> set:
    """Consonant trigrams for Arabic script; letter trigrams (prefixed) for English words."""
    arabic = "".join(ch for ch in s if not ("a" <= ch.lower() <= "z"))
    latin = re.sub(r"[^a-z]", "", light("".join(ch for ch in s if "a" <= ch.lower() <= "z" or ch == " ")))
    k = skeleton(arabic)
    g = {k[i:i + n] for i in range(len(k) - n + 1)}
    if USE_EN:
        g |= {"~" + latin[i:i + 4] for i in range(len(latin) - 3)}
    return g


USE_EN = False


class Matcher:
    def __init__(self, liturgy_path: str):
        lit = json.load(open(liturgy_path, encoding="utf-8"))
        self.order = []  # item ids in liturgy order
        self.blocks = []  # (item_id, field, grams)
        for sec in lit["sections"]:
            for it in sec["items"]:
                self.order.append(it["id"])
                for b in it["blocks"]:
                    if b["type"] != "text":
                        continue
                    for field in ("ar", "copAr"):
                        g = grams(b[field])
                        if g:
                            self.blocks.append((it["id"], field, g))
        df = {}
        for _, _, g in self.blocks:
            for x in g:
                df[x] = df.get(x, 0) + 1
        n = len(self.blocks)
        self.idf = {x: math.log(1 + n / c) for x, c in df.items()}
        self.pos = {iid: i for i, iid in enumerate(self.order)}

    def rank(self, text: str, candidates=None):
        """[(item_id, score, field_that_matched)] best first; [] when too little was heard."""
        q = grams(clean_asr(text))
        if len(q) < 4:
            return []  # too little speech to say anything
        qw = sum(self.idf.get(x, math.log(1 + len(self.blocks))) for x in q)
        best = {}
        for iid, field, g in self.blocks:
            if candidates is not None and iid not in candidates:
                continue
            s = sum(self.idf[x] for x in q & g) / qw
            if s > best.get(iid, (0, ""))[0]:
                best[iid] = (s, field)
        return sorted(((k, v[0], v[1]) for k, v in best.items()), key=lambda r: -r[1])


LOOP_CLEAN = False


def collapse_loops(words):
    """Keep one copy of a phrase the recognizer repeated over and over."""
    for n in range(2, 8):
        i = 0
        res = []
        while i < len(words):
            res.append(words[i])
            if len(res) >= 2 * n and res[-n:] == res[-2 * n:-n]:
                del res[-n:]
            i += 1
        words = res
    return words


def clean_asr(text: str) -> str:
    """Drop recognizer glitches: runs of a repeated word ("وقلنا وقلنا …") and stretched letters."""
    words = [w for w in text.split() if not re.fullmatch(r"(.)\1{3,}", w)]
    out = []
    for w in words:
        if len(out) >= 1 and out[-1] == w:
            continue  # immediate repeats
        out.append(w)
    # a window dominated by one or two words repeating is a glitch, not speech
    if len(out) >= 6 and len(set(out)) <= 2:
        return ""
    if LOOP_CLEAN:
        out = collapse_loops(out)
    return " ".join(re.sub(r"(.)\1{2,}", r"\1", w) for w in out)
