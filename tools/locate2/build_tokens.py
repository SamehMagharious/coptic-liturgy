"""Build the token text used by the Find-my-place engine v2 (src/domain/locate2).

For each acoustic model the app's liturgy text is tokenized offline with the model's own tokenizer, so the app never
tokenizes at runtime. Output: content/locate/st-basil.<model>.tokens.json

  {
    "model": "fc-ar", "fields": ["ar", "cop"], "main": "ar",
    "items": { "<item id>": { "w": [block weights], "t": [[b64 tokens per field] per block], "x": [b64 extra lines] } },
    "alts":  { "fraction": [ { "id": "fraction-28", "season": "any", "anyTime": true, "t": [b64 per field] } ] }
  }

Tokens are CTC ids shifted by +1 (0 = blank), stored as base64 of little-endian uint16 arrays.
Block weight = max(1, length of the block's main text (ar, else copAr; en for the English model)) — used to place
each token at its fractional position within its item (same rule as the lab's pos/seg.py).

  fc-ar    : NVIDIA FastConformer Arabic, sentencepiece BPE 1024; fields ar + copAr (Arabic script, no romanization)
  en-small : NeMo Conformer-CTC small English; fields en + extra English locate lines + romanized Coptic;
             greedy longest-match over its BPE pieces (as lab/acoustic/en.py)

Usage: python3 tools/locate2/build_tokens.py [--models DIR] [--check-lab]
"""
from __future__ import annotations

import argparse
import base64
import json
import re
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "audio"))
from align_cues import romanize  # noqa: E402  (same romanizer as the lab)

LIT = ROOT / "content/liturgies/st-basil.json"
EXTRA_EN = ROOT / "content/locate/st-basil.en.json"
FRACTIONS = ROOT / "content/locate/fractions.json"
OUT = ROOT / "content/locate"


def b64(tokens: list[int]) -> str:
    return base64.b64encode(np.asarray(tokens, dtype="<u2").tobytes()).decode("ascii")


class FcAr:
    id = "fc-ar"
    fields = ("ar", "cop")
    main = "ar"

    def __init__(self, models: Path):
        import sentencepiece as spm
        m = next((models / "ar-fc").glob("*_tokenizer.model"))
        self.sp = spm.SentencePieceProcessor(model_file=str(m))

    def tokens(self, text: str, field: str) -> list[int]:
        return [i + 1 for i in self.sp.encode(text)] if text else []


class EnSmall:
    id = "en-small"
    fields = ("en", "cop")
    main = "en"

    def __init__(self, models: Path):
        lines = (models / "en-conformer-small/tokens.txt").read_text(encoding="utf-8").splitlines()
        pieces = [l.rsplit(" ", 1)[0] for l in lines]
        self.idx = {p: i for i, p in enumerate(pieces) if p not in ("<unk>", "<blk>")}
        self.maxl = max(len(p) for p in self.idx)

    def _bpe(self, text: str) -> list[int]:
        out = []
        for w in re.sub(r"[^a-z' ]", " ", (text or "").lower()).split():
            s = "▁" + w
            i = 0
            while i < len(s):
                for L in range(min(self.maxl, len(s) - i), 0, -1):
                    p = s[i:i + L]
                    if p in self.idx:
                        out.append(self.idx[p] + 1)
                        i += L
                        break
                else:
                    i += 1
        return out

    def tokens(self, text: str, field: str) -> list[int]:
        if not text:
            return []
        return self._bpe(romanize(text)) if field == "cop" else self._bpe(text)


def field_text(block: dict, field: str) -> str | None:
    return block.get("copAr") if field == "cop" else block.get(field)


def build(model, lit: dict, extra: dict, fractions: dict) -> dict:
    items = {}
    for sec in lit["sections"]:
        for it in sec["items"]:
            blocks = [b for b in it["blocks"] if b["type"] == "text"]
            w = [max(1, len(b.get(model.main) or b.get("copAr") or "")) for b in blocks]
            t = [[b64(model.tokens(field_text(b, f), f)) for f in model.fields] for b in blocks]
            entry = {"w": w, "t": t}
            if "en" in model.fields and extra.get(it["id"]):
                entry["x"] = [b64(model.tokens(l, "en")) for l in extra[it["id"]]]
            items[it["id"]] = entry
    alts = {}
    for a in fractions["fractions"]:
        alts.setdefault("fraction", []).append({
            "id": a["id"], "season": a["season"], "anyTime": a["anyTime"],
            "t": [b64(model.tokens(a.get("copAr" if f == "cop" else f) or "", f)) for f in model.fields],
        })
    return {"model": model.id, "fields": list(model.fields), "main": model.main, "items": items, "alts": alts}


def check_lab(models: Path) -> None:
    """Token-for-token equality with the lab's tokenizers (lab/acoustic/fc.py, en.py)."""
    sys.path.insert(0, "/home/claude/lab/acoustic")
    import fc, en  # type: ignore
    lit = json.loads(LIT.read_text(encoding="utf-8"))
    a, e = FcAr(models), EnSmall(models)
    n = 0
    for sec in lit["sections"]:
        for it in sec["items"]:
            for b in it["blocks"]:
                if b["type"] != "text":
                    continue
                for f in ("ar", "cop"):
                    s = field_text(b, f)
                    if s:
                        assert a.tokens(s, f) == fc.tokens(s), (it["id"], f)
                        n += 1
                if b.get("en"):
                    assert e.tokens(b["en"], "en") == en.tokens(b["en"]), it["id"]
                if b.get("copAr"):
                    assert e.tokens(b["copAr"], "cop") == en.tokens(romanize(b["copAr"])), it["id"]
    print(f"tokenizers match the lab on {n} Arabic-script blocks")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", default="/home/claude/models")
    ap.add_argument("--check-lab", action="store_true")
    args = ap.parse_args()
    models = Path(args.models)
    lit = json.loads(LIT.read_text(encoding="utf-8"))
    extra = json.loads(EXTRA_EN.read_text(encoding="utf-8"))
    fractions = json.loads(FRACTIONS.read_text(encoding="utf-8"))
    for model in (FcAr(models), EnSmall(models)):
        data = build(model, lit, extra, fractions)
        path = OUT / f"st-basil.{model.id}.tokens.json"
        path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"{path.relative_to(ROOT)}: {path.stat().st_size / 1024:.0f} KB")
    if args.check_lab:
        check_lab(models)


if __name__ == "__main__":
    main()
