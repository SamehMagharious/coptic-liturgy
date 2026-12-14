"""Export what the Find-my-place engine v2 takes from the lab (/home/claude/lab, notebook iterations 3–4).
Run once when the lab changes; the outputs are committed, so the app never needs the lab.

  content/locate/fractions.json   seasonal Fraction prayers (locate-only alternatives of item "fraction")
  content/locate/durations.json   expected seconds per item (Arabic-paced and English-paced), from the live Masses'
                                  label spans, then the hymn recordings' first-pass cues, then text length x rate
  content/locate/offsets.json     per-item chance-level offsets of the spotting score per model (lab/alt/debias.py,
                                  learned from all Masses using that model) — optional in the engine
  /home/claude/lab/export/locate2-parity.json   per-Mass setup for src/domain/locate2/parity.lab.test.ts
                                  (leave-one-Mass-out durations, today's items, seasons, text source)

  --ws (iteration 5, word spotting; only these outputs):
  content/locate/ws-offsets.json  per-item chance level of the word-alignment score (lab/wordspot/debias_ws.py, k = 0,
                                  60 s window, reversed-order null), learned from all Arabic Masses
  /home/claude/lab/export/locate2-ws.json  per Mass: leave-one-Mass-out offsets + the lab's heard words (greedy, 5 s
                                  blocks) + the lab's iteration-5 results, for ws.parity.lab.test.ts
"""
import json, os, sys
from pathlib import Path

os.environ.setdefault("LAB_ALT", "1")
os.environ.setdefault("LAB_ALT_SEASON", "1")
os.environ.setdefault("LAB_ALT_TEXT", "0")
LAB = Path("/home/claude/lab")
ROOT = Path(__file__).resolve().parents[2]
for p in ("eval", "acoustic", "pos", "alt"):
    sys.path.insert(0, str(LAB / p))

import alt as ALT  # noqa: E402
from durations import durations  # noqa: E402
import locate  # noqa: E402
from harness import ORDER  # noqa: E402

SOURCE = {
    "title": "The Prayers of the Holy Fractions",
    "credit": "St. Mary Coptic Orthodox Church, Ottawa — Fraction Prayers booklet",
    "url": "https://audio.stmary-ottawa.org/OLD/publications/Fraction_Prayers.pdf",
}


def fractions():
    d = json.load(open(LAB / "data/alt_texts.json", encoding="utf-8"))["fraction"]
    out = []
    for a in d:
        e = {"id": a["id"], "title": a["title"], "season": a["season"], "anyTime": a["id"] in ALT.ANY}
        for f in ("ar", "en", "copAr"):
            if a.get(f):
                e[f] = a[f]
        out.append(e)
    return {"note": "Locate-only alternatives of item 'fraction' (used for listening, not shown as text).",
            "source": SOURCE, "fractions": out}


def main():
    (ROOT / "content/locate/fractions.json").write_text(
        json.dumps(fractions(), ensure_ascii=False, indent=0), encoding="utf-8")
    dur = {}
    for lang in ("ar", "en"):
        d, rate = durations(exclude=(), lang=lang)
        dur[lang] = {k: round(float(v), 1) for k, v in d.items()}
    (ROOT / "content/locate/durations.json").write_text(json.dumps(
        {"note": "Expected seconds per item: live Masses' label spans, else hymn recordings' first pass, else text x rate.",
         **dur}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    try:
        import debias  # noqa: E402
        off = {}
        for model, fields, delta, mid in (("fc", ("ar", "cop"), 6.0, "fc-ar"), ("en", ("en", "cop"), 4.0, "en-small")):
            o = debias.offsets("__none__", model, fields, delta)
            off[mid] = {k: round(float(o[i]), 2) for i, k in enumerate(ORDER) if abs(o[i]) > 1e-6}
        (ROOT / "content/locate/offsets.json").write_text(json.dumps(off, separators=(",", ":")), encoding="utf-8")
    except Exception as e:  # offsets need cached grids; skip if unavailable
        print("offsets skipped:", e)
    parity = {}
    for rec, lang in locate.LANG.items():
        d, _ = durations(exclude=(rec,), lang=lang)
        parity[rec] = {
            "lang": lang,
            "model": "fc-ar" if lang == "ar" else "en-small",
            "active": [k for k in ORDER if k not in locate.EXCLUDE[rec]],
            "fractionSeasons": sorted(ALT.REC_SEASON.get(rec, set())),
            "durations": {k: float(v) for k, v in d.items()},
            "text": "fc-text" if lang == "ar" else "whisper-base",
        }
    (LAB / "export").mkdir(exist_ok=True)
    (LAB / "export/locate2-parity.json").write_text(json.dumps(parity), encoding="utf-8")
    print("exported")


WS_RECS = ("a_minasamy", "d_ayad", "e_yousef", "h_bm1", "h_bm1d")
WS_RESULT = "r5_p4ws_K_ws20_m_ws5_off0_rev1_win60_{rec}.json"


def ws_export():
    for p in ("wordspot",):
        sys.path.insert(0, str(LAB / p))
    import debias_ws  # noqa: E402
    import ws  # noqa: E402
    from wslocator import WSLocator  # noqa: E402

    def make(r):
        return WSLocator(w_ws=1.0, K_ws=20.0, ws_kw=dict(th=0.72, gl=0.15, gh=1.0, gh_tail=0.5), ws_window=60.0,
                         ws_rev=1.0, model="fc", fields=("ar", "cop"), delta=6.0, K=100, margin=20,
                         text=("fc-text", 6), track_kw={"null_q": 0.99})

    def as_items(o):
        return {k: round(float(o[i]), 4) for i, k in enumerate(ORDER) if abs(o[i]) > 1e-9}

    allo = debias_ws.offsets("__none__", make, k=0.0, window=60.0, rev=1.0)
    (ROOT / "content/locate/ws-offsets.json").write_text(json.dumps(
        {"note": "Per-part chance level of the word-alignment score (lab iteration 5), Arabic model.",
         "fc-ar": as_items(allo)}, separators=(",", ":")), encoding="utf-8")
    out = {}
    for rec in WS_RECS:
        res = json.load(open(LAB / "cache" / WS_RESULT.format(rec=rec)))[rec]
        out[rec] = {
            "offsets": as_items(debias_ws.offsets(rec, make, k=0.0, window=60.0, rev=1.0)),
            "words": ws.heard_words(rec),
            "lab": {k: {kk: vv for kk, vv in res[k].items() if kk != "runs"} if isinstance(res[k], dict) else res[k]
                    for k in ("spoken", "chant", "follow")},
        }
    (LAB / "export/locate2-ws.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    print("exported ws")


if __name__ == "__main__":
    if "--ws" in sys.argv:
        ws_export()
    else:
        main()
