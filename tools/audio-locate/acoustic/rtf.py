import sys, time, numpy as np, torch, subprocess
sys.path.insert(0, "/home/claude/coptic-liturgy/tools/audio")
import align_cues as A
def load(path, ss=60, t=30):
    raw = subprocess.check_output(["ffmpeg","-v","error","-ss",str(ss),"-t",str(t),"-i",path,"-ac","1","-ar","16000","-f","f32le","-"])
    return np.frombuffer(raw, np.float32)
x = load("/home/claude/asr/audio/ayad/04.Reconciliation_Prayer.mp3")
m = A.load_model("/home/claude/mms/model.pt")
w = torch.from_numpy(x.copy())[None]; w = torch.nn.functional.layer_norm(w, w.shape)
with torch.inference_mode():
    m(w); t=time.time(); e32,_=m(w); t32=time.time()-t
q = torch.ao.quantization.quantize_dynamic(m, {torch.nn.Linear}, dtype=torch.qint8)
with torch.inference_mode():
    q(w); t=time.time(); e8,_=q(w); t8=time.time()-t
a=e32[0].argmax(-1); b=e8[0].argmax(-1)
print(f"fp32 {t32:.2f}s for 30s (RTF {t32/30:.3f}); int8 {t8:.2f}s (RTF {t8/30:.3f}); argmax agree {(a==b).float().mean():.3f}")
lp32=torch.log_softmax(e32[0],-1); lp8=torch.log_softmax(e8[0],-1)
print("mean abs logprob diff", (lp32-lp8).abs().mean().item())
