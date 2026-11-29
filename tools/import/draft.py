"""Turn extracted page events into a draft list of liturgy blocks for curation.

Usage: python3 -I draft.py pages.json pages2.json out.json
"""
import json
import re
import sys

ARABIC = re.compile(r"[؀-ۿ]")
LATIN = re.compile(r"[A-Za-z]")


def flow(s: str) -> str:
    """Join hard-wrapped lines; keep '+' strophe markers as line breaks."""
    s = s.replace("\r", "")
    s = re.sub(r"\s*\n\s*", " ", s)
    s = re.sub(r"\s*\+\s*", "\n+ ", s).strip()
    if s.startswith("+ "):
        pass
    s = re.sub(r"\s{2,}", " ", s.replace("\n+ ", " ")).replace(" ", "\n+ ")
    return s.strip()


def norm(s: str) -> str:
    s = re.sub(r"[ً-ْـ]", "", s)  # tashkeel, tatweel
    s = re.sub(r"[^ء-ي]", "", s)
    return s.replace("أ", "ا").replace("إ", "ا").replace("آ", "ا").replace("ة", "ه").replace("ى", "ي")


ROLE_PAT = [
    ("people", r"الشعب|المرتلون|المرتلين|الخورس"),
    ("deacon", r"الشماس|الشمامسة"),
    ("priest", r"الكاهن|الأب الكاهن|الأسقف"),
]


def role_from(text: str):
    head = text[:60]
    found = []
    for role, pat in ROLE_PAT:
        m = re.search(pat, head)
        if m:
            found.append((m.start(), role))
    return sorted(found)[0][1] if found else None


LABELS = {"priest": "priest", "people": "people", "deacon": "deacon", "congregation": "people", "chanters": "people", "bishop": "priest"}


def tri_index(page):
    out = []
    cur = None
    for e in page["events"]:
        if e["t"] != "tri":
            continue
        en = e["en"]
        m = re.match(r"\s*(Priest|People|Deacon|Congregation|Chanters|Bishop)\s*:\s*", en, re.I)
        if m:
            cur = LABELS[m.group(1).lower()]
            en = en[m.end():]
        ar = re.sub(r"^(الكاهن|الشعب|الشماس|المرتلون)\s*:\s*", "", e["ar"].strip())
        toks = set(norm_words(ar))
        if toks:
            out.append({"role": cur, "en": flow(en), "toks": toks})
    return out


def norm_words(s):
    return [w for w in (norm(x) for x in s.split()) if len(w) > 1]


def best_tri(tris, ar):
    toks = set(norm_words(ar))
    if not toks:
        return None, 0
    best, score = None, 0
    for t in tris:
        inter = len(toks & t["toks"])
        sc = inter / max(1, min(len(toks), len(t["toks"])))
        if sc > score:
            best, score = t, sc
    return best, score


def page_blocks(page):
    blocks = []
    role = None
    seen = set()
    tris = tri_index(page)
    for e in page["events"]:
        t = e["t"]
        if t == "rubric":
            r = role_from(e["ar"])
            txt = flow(e["ar"])
            # Rubric that is only a role cue ("يقول الشعب:") just sets the role
            if r:
                role = r
            if len(norm(txt)) > 12 or not r:
                blocks.append({"kind": "rubric", "ar": txt})
        elif t in ("pair", "multi"):
            if t == "pair":
                ar, mu = e["ar"], e["mu"]
            else:
                arab = [c for c in e["cells"] if ARABIC.search(c) and not LATIN.search(c[:40])]
                if len(arab) < 2:
                    continue
                ar, mu = arab[0], arab[1]
            if not ARABIC.search(mu):
                continue
            key = norm(ar)[:80]
            if key in seen:
                continue
            seen.add(key)
            r = role_from(ar) or role
            ar = re.sub(r"^(الكاهن|الشعب|الشماس)\s*:\s*", "", flow(ar))
            t, sc = best_tri(tris, ar)
            b = {"kind": "text", "role": r, "ar": ar, "mu": flow(mu)}
            if t and sc >= 0.6:
                if t["role"]:
                    b["role"] = t["role"]
                b["en"] = t["en"]
                b["match"] = round(sc, 2)
            blocks.append(b)
    return blocks


def main():
    p1 = json.load(open(sys.argv[1], encoding="utf-8"))
    p2 = json.load(open(sys.argv[2], encoding="utf-8"))
    out = {}
    for prefix, pages in (("b", p1), ("x", p2)):
        for p in pages:
            out[f"{prefix}{p['n']:02d}"] = {"title": p["title"], "url": p["url"], "blocks": page_blocks(p)}
    json.dump(out, open(sys.argv[3], "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
