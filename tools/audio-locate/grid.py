"""Compare matcher variants. Tune on one recording ('dev'), report on both."""
import io, json, sys, contextlib, importlib
sys.path.insert(0, __import__("os").path.dirname(__file__))
import matcher
LIT = __import__("os").path.join(__import__("os").path.dirname(__file__), "../../content/liturgies/st-basil.json")
rows = [json.loads(l) for l in open(__import__("os").path.join(__import__("os").path.dirname(__file__), "transcripts-whisper-small.jsonl"), encoding="utf-8")]

VARIANTS = {
    "v1 baseline": dict(),
    "+loops": dict(LOOP_CLEAN=True),
    "+loops+en": dict(LOOP_CLEAN=True, USE_EN=True),
    "+loops+en+z=s": dict(LOOP_CLEAN=True, USE_EN=True, EXTRA_FOLD={"ز": "س"}),
    "+loops+en+z=s+ain": dict(LOOP_CLEAN=True, USE_EN=True, EXTRA_FOLD={"ز": "س"}, EXTRA_VOWELS={"ع"}),
    "+loops+en+z=s+ain+kh=k": dict(LOOP_CLEAN=True, USE_EN=True, EXTRA_FOLD={"ز": "س", "خ": "ك"}, EXTRA_VOWELS={"ع"}),
    "+loops+en+z=s+ain+b=f": dict(LOOP_CLEAN=True, USE_EN=True, EXTRA_FOLD={"ز": "س", "ب": "ف"}, EXTRA_VOWELS={"ع"}),
}
import evaluate_core
for name, cfg in VARIANTS.items():
    importlib.reload(matcher)
    for k, v in cfg.items():
        setattr(matcher, k, v)
    M = matcher.Matcher(LIT)
    res = {rec: evaluate_core.score(rows, M, matcher, rec) for rec in ("ayad", "hedra")}
    f = lambda r: f"heard {r['heard']:3} | prior top1 {r['B1']/r['heard']:.0%} top3 {r['B3']/r['heard']:.0%} 40s {r['C1']/r['heard']:.0%} | noPrior {r['A1']/r['heard']:.0%} | coptic-hits {r['cop']:2}"
    print(f"{name:28} DEV ayad  {f(res['ayad'])}")
    print(f"{'':28} TEST hedra {f(res['hedra'])}")
