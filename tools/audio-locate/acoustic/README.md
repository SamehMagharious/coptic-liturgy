# Experiment 4: locate by acoustic matching against the known text (CTC "spotting")

Instead of speech-to-text and then fuzzy text matching, match the audio directly against the liturgy
text with Meta's MMS multilingual CTC model (wav2vec2-large, 300M parameters, romanized letters,
the same model `tools/audio/align_cues.py` uses).

Build first: `gcc -O3 -march=native -shared -fPIC -o libspot.so spot.c`. Run: `emit.py q8 <rec…>` → `run_raw.py q8 <rec> 20 2` → `evaluate.py report`.

## Method
- `emit.py`: MMS log-probabilities (50 frames/s) for every track. int8 dynamic quantization (torch);
  computed per track in 30 s chunks with 2 s context and sliced per clip, so a clip "sees" ≤2 s outside itself.
- `spot.c` / `acoustic.py`: for each 20 s clip, a local CTC alignment over the whole liturgy text
  concatenated in order: Arabic + Coptic (romanized `copAr`) for Arabic Masses, English (+ the
  extra English locate lines) + Coptic for the English Mass. Frame cost = logp(label) − max logp
  (≤ 0, vs free decoding), plus a bonus δ (=2) each time the path enters a new letter. The path may start and end
  anywhere. Item score = best path ending in the item's text. Per clip, scores minus the clip median, divided by K (=40).
  About 0.1 s (Arabic, 52k letters) to 0.15 s (English, 72k letters) of C per 20 s clip.
- `evaluate.py`: the same clips, labels, belief tracker and protocols as `exp2.py`, and the same
  tracker settings (β 12). δ and K were tuned on Ayad only; Hedra and English are held out.
  - "debiased": subtracts each item's typical excess score, measured on the other recording with the same text mode.
  - "fused": acoustic score plus w × the Whisper-text score.

## Sampling
- Ayad: all 225 clips.
- Hedra: 227 of 282 clips. Two tracks were skipped (St. Gregory's liturgy and the seasonal fraction, both not in the app).
- English: 309 of 331 clips. The readings track was skipped.
- The Whisper baseline is recomputed on exactly the same clips, so it differs a little from parity.test.ts.

## Results
- Columns:
  - all1/all3: one clip, top-1/top-3 over all 76 items.
  - nr1/nr3: one clip, ~20 nearby parts.
  - w*: find mode with the nearby prior, as answered / right / median time.
  - n*: find mode with no prior, as answered / right / median time; n@20 and n@60 are accuracy after 20 s and 60 s.
  - foll: follow along, % right.

| rec | method | all1 | all3 | nr1 | nr3 | wAns | wOK | wT | nAns | nOK | nT | n@20 | n@60 | foll |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Ayad (dev) | Whisper text | .50 | .56 | .74 | .87 | .95 | .77 | 40s | .91 | .84 | 40s | .39 | .64 | .64 |
| | acoustic | .58 | .68 | .74 | .88 | .93 | .93 | 40s | .91 | .91 | 40s | .55 | .71 | .76 |
| | acoustic debiased | .59 | .71 | .70 | .85 | .92 | .94 | 40s | .89 | .91 | 60s | .59 | .71 | .77 |
| | fused 0.5 | .64 | .74 | .76 | .87 | .96 | .83 | 30s | .93 | .81 | 40s | .59 | .72 | .73 |
| Hedra (held out) | Whisper text | .27 | .41 | .55 | .87 | .86 | .75 | 40s | .79 | .70 | 60s | .28 | .47 | .52 |
| | acoustic | .44 | .55 | .61 | .79 | .79 | .97 | 40s | .78 | .95 | 40s | .38 | .56 | .70 |
| | acoustic debiased | .47 | .57 | .63 | .85 | .79 | .97 | 40s | .78 | .95 | 40s | .42 | .61 | .72 |
| | fused 0.5 | .49 | .59 | .60 | .80 | .88 | .91 | 40s | .83 | .92 | 40s | .45 | .60 | .74 |
| English (held out) | Whisper text | .48 | .57 | .83 | .90 | .83 | .85 | 20s | .77 | .90 | 40s | .51 | .62 | .77 |
| | acoustic | .56 | .63 | .67 | .81 | .90 | .86 | 20s | .85 | .80 | 20s | .54 | .64 | .76 |
| | fused 0.5 | .59 | .69 | .71 | .83 | .90 | .86 | 20s | .87 | .80 | 20s | .58 | .67 | .78 |

- **Arabic Masses:** acoustic beats Whisper text on held-out Hedra. When it answers it is right 95–97% of the time (vs 70–75%), and follow is .70–.74 (vs .52). It answers a bit less often (.79 vs .86): its stronger evidence makes the tracker more cautious.
- **English Mass:** Whisper English is already good. Acoustic finds more without a prior (.85 answered vs .77, .56 vs .48 all-items top-1) but is less precise nearby. Fused is the best overall.
- **Quantization:** int8 vs fp32 on 25 Ayad clips gave the same top-1 in 80% of clips, the fp32 top-1 inside the int8 top-3 in 92%, and median score correlation 1.00.

## Compute
- MMS on this 2-core x86 CPU: fp32 RTF 0.30, int8 RTF 0.16 standalone, i.e. 3.2–6 s of compute per 20 s tick.
- Model size: ~1.2 GB fp32, ~0.3 GB int8.
- Phone estimate: ~22 GMAC (~44 GFLOP) per audio second, or ~0.9 TFLOP per 20 s tick. That should take well under 1 s on an iPhone Neural Engine or GPU via Core ML. ONNX Runtime / WASM in Safari would be roughly 5–10× slower than native, which is still within a 20 s tick but heavy on battery. A distilled or smaller model is the obvious next step.
- ONNX export could not be completed here: it needs >5.5 GB RAM.
