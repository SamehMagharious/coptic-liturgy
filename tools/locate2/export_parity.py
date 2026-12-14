"""Export the lab's evaluation protocol for src/domain/locate2/parity.lab.test.ts (lab-only; needs /home/claude/lab).

Writes /home/claude/lab/export/locate2-probes.json: per Mass the find probes (spoken + chant, same seeds as the lab's
harness2), the follow starts with their start-hint item, the ground truth (confident spans, order spans, gap hold),
the audio length, and the lab's P4 results (cache/r4_posnull_alt1snt_*.json) to compare against.
Run after tools/locate2/export_lab.py."""
import glob, json, os, sys
from pathlib import Path
os.environ.setdefault("LAB_ALT", "1"); os.environ.setdefault("LAB_ALT_SEASON", "1"); os.environ.setdefault("LAB_ALT_TEXT", "0")
LAB = Path("/home/claude/lab")
for p in ("eval", "acoustic", "pos", "alt"):
    sys.path.insert(0, str(LAB / p))
import harness as H, harness2 as H2  # noqa: E402
import locate  # noqa: E402

def p4_results():
    out = {}
    for f in glob.glob(str(LAB / "cache/r4_posnull_alt1snt_*.json")):
        if f.endswith("_fr.json"): continue
        for rec, r in json.load(open(f)).items():
            out[rec] = {k: {kk: vv for kk, vv in v.items() if kk != "runs"} if isinstance(v, dict) else v
                        for k, v in r.items() if k in ("spoken", "chant", "follow")}
    for f in glob.glob(str(LAB / "cache/r5_p4__*.json")):          # iteration 5: P4 on the Bola Malak proxies
        if f.endswith("_fixed.json"): continue
        for rec, r in json.load(open(f)).items():
            out.setdefault(rec, {k: {kk: vv for kk, vv in v.items() if kk != "runs"} if isinstance(v, dict) else v
                                 for k, v in r.items() if k in ("spoken", "chant", "follow")})
    return out

def main():
    res = p4_results(); out = {}
    for rec in locate.LANG:
        if not (LAB / f"labels/{rec}.json").exists() or not (LAB / f"data/{rec}.wav").exists(): continue
        out[rec] = {
            "seconds": len(H.audio(rec)) / 16000,
            "spoken": H.probes(rec, 20, 0),
            "chant": H2.chant_probes(rec, 20, 0),
            "follow": [[s, H.truth_at(rec, s)] for s in H.probes(rec, 4, 100, need=600)],
            "spans": [{"start": s["start"], "end": s["end"], "item": s["item"]} for s in H.spans(rec)],
            "orderSpans": [{"start": s["start"], "end": s["end"], "lo": s["lo"], "hi": s["hi"]} for s in H2.order_spans(rec)],
            "gapHold": H.GAP_HOLD,
            "lab": res.get(rec),
        }
        print(rec, "lab P4:", "yes" if res.get(rec) else "missing", flush=True)
    (LAB / "export/locate2-probes.json").write_text(json.dumps(out))

if __name__ == "__main__":
    main()
