"""Build content/locate/<liturgy>.en.json: English lines of each item's source pages.

Used only for listening ("Find my place"), not for display: it fills in English for
parts whose blocks have no `en` yet. Same logic as tools/audio-locate matcher2.extra_english_from_source.

Usage: python3 -I build_locate_en.py pages.json pages2.json st-basil.json out.json
"""
import json
import re
import sys

ROLE = re.compile(r"^\s*(Priest|People|Deacon|Congregation|Chanters|Bishop|Reader)\s*:\s*", re.I)


# Drop an extra line only when it is a long line almost entirely contained in another part's own English
# (a prayer reprinted on a neighbouring page). Short shared responses ("Lord have mercy") stay.
MIN_WORDS, SAME = 8, 0.8


def words(s):
    return set(re.findall(r"[a-z]+", s.lower()))


def contained(a, b):
    """Share of line a's words found in b."""
    return len(a & b) / max(1, len(a))


def main():
    pages_json, pages2_json, liturgy_path, out_path = sys.argv[1:5]
    by_url = {}
    for path in (pages_json, pages2_json):
        for p in json.load(open(path, encoding="utf-8")):
            lines = []
            for e in p["events"]:
                if e["t"] == "tri" and e.get("en"):
                    t = ROLE.sub("", e["en"]).strip()
                    t = re.sub(r"\s+", " ", t)
                    if t:
                        lines.append(t)
            by_url[p["url"]] = lines
    lit = json.load(open(liturgy_path, encoding="utf-8"))
    # English each part already has in the app; an extra line that duplicates ANOTHER part's
    # own English (e.g. the Lord's Prayer printed at the end of the Fraction page) is dropped,
    # so it cannot pull the locator to the wrong neighbour.
    own = []
    for sec in lit["sections"]:
        for it in sec["items"]:
            for b in it["blocks"]:
                if b["type"] == "text" and b.get("en"):
                    own.append((it["id"], words(b["en"])))
    out = {}
    dropped = 0
    for sec in lit["sections"]:
        for it in sec["items"]:
            lines = []
            for t in (t for u in it.get("sources", []) for t in by_url.get(u, [])):
                w = words(t)
                if len(w) >= MIN_WORDS and any(oid != it["id"] and contained(w, ow) >= SAME for oid, ow in own):
                    dropped += 1
                    continue
                lines.append(t)
            if lines:
                out[it["id"]] = lines
    json.dump(out, open(out_path, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print(f"items={len(out)} lines={sum(len(v) for v in out.values())} dropped_duplicates={dropped}")


if __name__ == "__main__":
    main()
