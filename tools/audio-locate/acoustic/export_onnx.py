"""Export MMS (wav2vec2-large CTC, 300M) to ONNX and quantize to int8 (onnxruntime dynamic quantization)."""
import sys, torch
sys.path.insert(0, "/home/claude/coptic-liturgy/tools/audio")
import align_cues as A
m = A.load_model("/home/claude/mms/model.pt")

class W(torch.nn.Module):
    def __init__(s, m): super().__init__(); s.m = m
    def forward(s, x):
        x = (x - x.mean(-1, keepdim=True)) / torch.sqrt(x.var(-1, keepdim=True, unbiased=False) + 1e-5)
        e, _ = s.m(x)
        e = torch.cat([e[..., :1], e[..., 4:]], dim=-1)
        return torch.log_softmax(e, dim=-1)

x = torch.zeros(1, 16000 * 10)
torch.onnx.export(W(m).eval(), (x,), "/home/claude/mms/onnx/mms_fp32.onnx", input_names=["audio"], output_names=["logp"],
                  dynamic_axes={"audio": {1: "n"}, "logp": {1: "t"}}, opset_version=17, dynamo=False)
print("exported")
from onnxruntime.quantization import quantize_dynamic, QuantType
quantize_dynamic("/home/claude/mms/onnx/mms_fp32.onnx", "/home/claude/mms/onnx/mms_int8.onnx", weight_type=QuantType.QInt8)
print("quantized")
