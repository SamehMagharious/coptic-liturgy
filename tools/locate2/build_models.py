"""Build the browser models for Find-my-place v2 (blank-first CTC log-probs) and split them for GitHub Pages.

  python3 tools/locate2/build_models.py            # both models -> public/models/<id>/
Inputs (outside the repo): /home/claude/models/{ar-fc, ar-fc-ctc, en-conformer-small}.
fc-ar   : int8 FastConformer encoder (sherpa export) + NeMo CTC head (Conv1d 512->1025) appended as
          Transpose -> MatMul -> Add -> LogSoftmax, head rows reordered so blank (NeMo: last) is column 0.
en-small: NeMo Conformer-CTC small int8 (already outputs log-probs, blank last) + Gather reordering blank to 0.
Output: logprobs [B, T, 1025] (natural log), blank = 0, BPE token k -> k + 1.
"""
import hashlib, json, os, sys
import numpy as np, onnx
from onnx import helper, numpy_helper, TensorProto

M = "/home/claude/models"
OUT = os.path.join(os.path.dirname(__file__), "../../public/models")
PART = 40 * 1024 * 1024
V = 1025

def fb_and_window():
    fb = np.load(f"{M}/ar-fc/pre_fb.npy")[0].astype(np.float32)    # 80 x 257
    win = np.load(f"{M}/ar-fc/pre_window.npy").astype(np.float32)  # 400
    return fb, win

def build_fc():
    m = onnx.load(f"{M}/ar-fc-ctc/encoder.int8.onnx")
    h = np.load(f"{M}/ar-fc/ctc_head.npz"); w, b = h["w"].astype(np.float32), h["b"].astype(np.float32)  # 1025x512
    order = np.r_[V - 1, 0:V - 1]
    w, b = w[order], b[order]
    g = m.graph
    g.initializer.extend([numpy_helper.from_array(w.T.copy(), "ctc_w"), numpy_helper.from_array(b, "ctc_b")])
    g.node.extend([
        helper.make_node("Transpose", ["outputs"], ["ctc_in"], perm=[0, 2, 1]),
        helper.make_node("MatMul", ["ctc_in", "ctc_w"], ["ctc_z0"]),
        helper.make_node("Add", ["ctc_z0", "ctc_b"], ["ctc_z"]),
        helper.make_node("LogSoftmax", ["ctc_z"], ["logprobs"], axis=-1),
    ])
    keep = [o for o in g.output if o.name == "encoded_lengths"]
    del g.output[:]
    g.output.extend([helper.make_tensor_value_info("logprobs", TensorProto.FLOAT, ["B", "T", V])] + keep)
    pieces = [l.rstrip("\n") for l in open(f"{M}/ar-fc/e7a019581cd54cce88ac2acf8e4c54a3_tokenizer.vocab", encoding="utf-8")]
    pieces = [p.split("\t")[0] for p in pieces]
    return m, pieces, 12.5

def build_en():
    m = onnx.load(f"{M}/en-conformer-small/model.int8.onnx")
    g = m.graph
    out = g.output[0].name
    for n in g.node:
        for i, o in enumerate(n.output):
            if o == out: n.output[i] = "lp_blank_last"
    g.initializer.append(numpy_helper.from_array(np.r_[V - 1, 0:V - 1].astype(np.int64), "blank_first"))
    g.node.append(helper.make_node("Gather", ["lp_blank_last", "blank_first"], ["logprobs"], axis=2))
    del g.output[:]
    g.output.extend([helper.make_tensor_value_info("logprobs", TensorProto.FLOAT, ["B", "T", V])])
    pieces = [l.rsplit(" ", 1)[0] for l in open(f"{M}/en-conformer-small/tokens.txt", encoding="utf-8").read().splitlines()][:V - 1]
    return m, pieces, 25.0

def write(mid, m, pieces, fps):
    d = os.path.join(OUT, mid); os.makedirs(d, exist_ok=True)
    for f in os.listdir(d): os.remove(os.path.join(d, f))
    onnx.checker.check_model(m)
    blob = m.SerializeToString()
    parts = []
    for i in range(0, len(blob), PART):
        chunk = blob[i:i + PART]; name = f"model.part{len(parts):02d}.bin"
        open(os.path.join(d, name), "wb").write(chunk)
        parts.append({"file": name, "bytes": len(chunk), "sha256": hashlib.sha256(chunk).hexdigest()})
    man = {"id": mid, "version": hashlib.sha256(blob).hexdigest()[:12], "bytes": len(blob), "parts": parts,
           "fps": fps, "vocabSize": V, "blank": 0,
           "featureConfig": {"sampleRate": 16000, "preemph": 0.97, "nFft": 512, "winLength": 400, "hop": 160,
                             "nMels": 80, "logGuard": 2 ** -24, "normalize": "per_feature", "files": "../features.json"},
           "input": {"features": "audio_signal", "length": "length"}, "output": "logprobs",
           "tokens": pieces}
    json.dump(man, open(os.path.join(d, "manifest.json"), "w"), ensure_ascii=False)
    print(mid, len(blob) / 1e6, "MB in", len(parts), "parts")
    return blob

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    fb, win = fb_and_window()
    json.dump({"fb": np.round(fb, 9).tolist(), "window": np.round(win, 9).tolist()}, open(os.path.join(OUT, "features.json"), "w"))
    which = sys.argv[1:] or ["fc-ar", "en-small"]
    if "fc-ar" in which: write("fc-ar", *build_fc())
    if "en-small" in which: write("en-small", *build_en())
