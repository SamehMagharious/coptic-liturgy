"""Matcher v2: Arabic-script text by consonant trigrams (as v1), English by words.

score_all(text) -> {item_id: score in [0,1]} using IDF-weighted feature overlap,
an item scoring as its best block. The heard text's script decides the features, so
Arabic, Coptic-Arabic and English Masses (and mixed ones) all work with one index.
"""
import json
import math
import re

from matcher import clean_asr, collapse_loops, skeleton  # same Arabic normalisation as the app

OLD_ENGLISH = {"thee": "you", "thou": "you", "ye": "you", "thy": "your", "thine": "your",
               "hath": "has", "doth": "does", "art": "are", "hast": "have", "shalt": "shall", "wilt": "will"}
STOP = {"the", "and", "of", "to", "a", "in", "for", "is", "o", "that", "we", "us", "our", "you", "your", "with",
        "be", "unto", "who", "which", "all", "this", "by", "on", "as", "are", "it", "from", "his", "him", "he"}


def en_words(s: str):
    words = re.findall(r"[a-z]+", s.lower())
    out = []
    for w in words:
        w = OLD_ENGLISH.get(w, w)
        for suf in ("eth", "est", "ing", "ed", "es", "s"):
            if len(w) > len(suf) + 3 and w.endswith(suf):
                w = w[: -len(suf)]
                break
        out.append(w)
    return out


def features(text: str):
    """Consonant trigrams for Arabic script + word unigrams/bigrams for English."""
    arabic = re.sub(r"[A-Za-z]", " ", text)
    k = skeleton(arabic)
    f = {k[i:i + 3] for i in range(len(k) - 2)}
    w = en_words(text)
    f |= {"w:" + x for x in w if x not in STOP}
    f |= {"b:" + a + "_" + b for a, b in zip(w, w[1:])}
    return f


def clean(text: str) -> str:
    t = clean_asr(text)
    return " ".join(collapse_loops(t.split()))


class Matcher2:
    def __init__(self, liturgy_path: str, extra_en: dict | None = None):
        lit = json.load(open(liturgy_path, encoding="utf-8"))
        self.order, self.blocks = [], []
        for sec in lit["sections"]:
            for it in sec["items"]:
                self.order.append(it["id"])
                for b in it["blocks"]:
                    if b["type"] != "text":
                        continue
                    for field in ("ar", "copAr", "en"):
                        if b.get(field):
                            self.blocks.append((it["id"], features(b[field])))
                for t in (extra_en or {}).get(it["id"], []):
                    self.blocks.append((it["id"], features(t)))
        df = {}
        for _, f in self.blocks:
            for x in f:
                df[x] = df.get(x, 0) + 1
        n = len(self.blocks)
        self.default_idf = math.log(1 + n)
        self.idf = {x: math.log(1 + n / c) for x, c in df.items()}
        self.pos = {iid: i for i, iid in enumerate(self.order)}

    def score_all(self, text: str) -> dict:
        q = features(clean(text))
        if len(q) < 4:
            return {}
        qw = sum(self.idf.get(x, self.default_idf) for x in q)
        best = {}
        for iid, f in self.blocks:
            common = q & f
            if not common:
                continue
            s = sum(self.idf[x] for x in common) / qw
            if s > best.get(iid, 0):
                best[iid] = s
        return best


def extra_english_from_source(pages_json: str, pages2_json: str, liturgy_path: str) -> dict:
    """All English lines of each item's source pages (St-Takla 3-column rows), to stand in
    for the English the app is still missing on some lines."""
    by_url = {}
    for path in (pages_json, pages2_json):
        for p in json.load(open(path, encoding="utf-8")):
            by_url[p["url"]] = [e["en"] for e in p["events"] if e["t"] == "tri" and e.get("en")]
    lit = json.load(open(liturgy_path, encoding="utf-8"))
    out = {}
    for sec in lit["sections"]:
        for it in sec["items"]:
            out[it["id"]] = [t for u in it.get("sources", []) for t in by_url.get(u, [])]
    return out
