# Find my place — engine v2 (beta)

Design validated in the lab (`/home/claude/lab`, notebook iterations 1–4; research doc "Find My Place — Research & Groundwork").
Runs next to the current Safari-speech engine, behind a "Beta" switch.

## Pipeline

```
mic (16 kHz mono) ─► acoustic model (ONNX Runtime Web, in a Worker) ─► CTC log-probs [T × V]
      every 5 s: model on the last 8 s (3 s context + 5 s new),   │  keep the newest 5 s of frames;
      the locator reads a rolling buffer of the last 20 s          │  (= lab emit_small.py)
                                                                     ├─► sound spotting vs today's token text  ─┐
                                                                     └─► greedy decode → words → text matcher ──┴─► position tracker ─► UI
```

## Contract between the parts

### Models (`src/platform/acoustic/`, files under `public/models/`)

| id | language | file(s) | fps | vocab | blank |
|---|---|---|---|---|---|
| `fc-ar` | Arabic (+ Coptic in Arabic letters) | NVIDIA FastConformer hybrid large, encoder + CTC head merged, int8 (~131 MB), split into ≤ 45 MB parts + manifest | 12.5 | 1024 BPE + blank | id 0 (BPE token k → k+1) |
| `en-small` | English (+ romanized Coptic) | NeMo Conformer-CTC small int8 (~46 MB) | 25 | its tokens.txt | id 0 (same shift rule) |

```ts
interface AcousticModel {
  id: "fc-ar" | "en-small";
  fps: number;
  vocabSize: number;                       // incl. blank at 0
  /** 16 kHz mono PCM → natural-log CTC posteriors, row-major [T × vocabSize], blank = column 0 */
  logProbs(pcm: Float32Array): Promise<{ lp: Float32Array; T: number }>;
  /** greedy CTC decode of token ids (blank-shifted) to text */
  decode(ids: number[]): string;
}
```
Features are computed in TypeScript and must match the lab's numpy preprocessing (`lab/acoustic/fc.py`, `en.py`).
Model files are fetched once, verified (sha-256), and kept in Cache Storage for offline use.

### Token text (`content/locate/st-basil.<model>.tokens.json`, built by `tools/locate2/build_tokens.py`)

Per item: the token sequences of its text (Arabic `ar` + Coptic `copAr` for `fc-ar`; English `en` + extra English lines +
romanized Coptic for `en-small`) and of its alternatives (seasonal Fractions, with season tags), tokenized with the
model's own tokenizer offline. The app never tokenizes at runtime.

### Locator (`src/domain/locate2/`, pure TypeScript, no DOM)

```ts
class Locator2 {
  constructor(opts: { model: "fc-ar" | "en-small"; activeItemIds: string[]; season tags; tokens; constants });
  reset(startHint?: string /* item id the user tapped */): void;
  /** called every update (5 s) with the posteriors of the last window, its end time (s), and optional greedy text */
  update(lp: Float32Array, T: number, tEnd: number, text?: string): LocateState;
}
type LocateState =
  | { kind: "listening" }
  | { kind: "off-script" }
  | { kind: "probable"; itemId: string; conf: number }
  | { kind: "confirmed"; itemId: string; conf: number };
```
Ports the lab's best configuration (P4: position tracker + off-script state + Fraction alternatives with calendar filter +
per-item chance correction, sound-only alternatives; tentative answer at 0.3) with constants exported from the lab.
A parity test replays the lab's cached posteriors and must reproduce the lab's find/follow numbers within ±5 points
(skipped when the lab folder is absent).

## Locator: lab parity (measured)

`src/domain/locate2/` reproduces the lab's P4 results exactly on all seven recorded Masses
(`LOCATE2_LAB=1 npx vitest run src/domain/locate2/parity.lab.test.ts`, ≈ 15 min; skipped without the lab).
Spoken probes · chant probes as answered / right / wrong-lock % / median s to lock, then follow:

| Mass | Locator2 (TypeScript) | Lab P4 |
|---|---|---|
| a_minasamy | 95/100/0/15 · 85/94/5/47.5 · .91 | identical |
| b_reda | 95/100/0/30 · 100/100/0/85 · .94 | identical |
| c_kyrillos | 90/94/5/40 · 55/100/0/110 · .86 | identical |
| d_ayad | 75/100/0/50 · 55/100/0/90 · .88 | identical |
| e_yousef | 95/100/0/30 · 75/93/5/95 · .97 | identical |
| f_jerome | 100/100/0/15 · 100/100/0/32.5 · .79 | identical |
| g_chicago | 55/82/10/5 · 20/100/0/107.5 · .94 | identical |

Cost per update in Node on the lab CPU: spotting a 20 s window ≈ 110–125 ms (fc-ar, 250 frames) and ≈ 195–215 ms
(en-small, 500 frames); the tracker step is a few ms. Expect roughly 2–4× that in Safari on an iPhone — well within
the 5 s update interval, but worth running in the Worker next to the model.

Notes for the integration:
- Text evidence in the lab came from the same Arabic model's greedy words (Arabic Masses) but from Whisper base
  (English Masses). In the app the English text will be en-small's own greedy words, which are weaker; English
  results may fall slightly below the table until measured.
- `useOffsets` (per-part chance offsets, `content/locate/offsets.json`) is off, as in P4.
- `fractionSeasonsFor(ctx)` maps the app calendar to the Fraction seasons; the lab only had the recordings' stated
  seasons, so this mapping is new and untested on recordings.

## Acoustic models in the browser: measured (agent M, 2026-12-13)

Files: `public/models/{fc-ar,en-small}/model.partNN.bin` (40 MB parts) + `manifest.json`, shared `public/models/features.json`
(mel filterbank + window). Built by `tools/locate2/build_models.py`, checked by `tools/locate2/verify_models.py`.

| | fc-ar | en-small |
|---|---|---|
| Download (once, then Cache Storage `models-<id>-<version>`) | 133.2 MB, 4 parts | 46.4 MB, 2 parts |
| ONNX graph | int8 encoder + fp32 CTC head + LogSoftmax, blank column 0 | same convention |
| Merged ONNX vs lab path (ORT CPU, 20 s clip) | max abs diff 4.8e-5, argmax 100% | 0.0, argmax 100% |
| TS features vs numpy (`acoustic.test.ts`, 20 s) | max abs diff 1.2e-4 | same code |
| Browser (ORT-web WASM) vs lab, same 20 s clip | argmax 98.8%, max |Δp| 0.10 | argmax 100%, max |Δp| 0.27 |
| Load from device cache → ready (Chromium) | 2.9–3.2 s | 2.8 s |
| First load from server (localhost, so ≈ parse + compile) | 4.2 s | 3.2 s |
| One update: 8 s audio → log-probs (Chromium, 1 thread) | 0.68 s (13% of the 5 s step) | 0.33 s (6.5%) |
| 20 s window | 1.9 s (RTF 0.09) | 1.0 s (RTF 0.05) |
| Memory with the model loaded (all Chromium processes, above idle page) | ≈ 620 MB | ≈ 400 MB |

- Desktop numbers are from this sandbox's x86 CPU, headless Chromium, WebAssembly SIMD, **single thread** (GitHub Pages cannot
  send COOP/COEP, so no WASM threads). The browser/lab gap is int8 kernel rounding between ORT builds, not features.
- `enableCpuMemArena: false` + `enableMemPattern: false` cut fc-ar memory from ≈ 755 MB to ≈ 620 MB with no speed loss.
- **iPhone estimate (not measured):** recent iPhones are similar to or faster than this CPU single-threaded, but Safari's
  WASM is typically 1.5–3× slower than Chromium for ORT → about 1–2 s per 5 s update for fc-ar (20–40% busy), 0.5–1 s for
  en-small. Fits, with battery cost. **Main risk: memory** — ≈ 600 MB for fc-ar may approach Safari's per-tab limit on
  4 GB iPhones; test early on the oldest supported phone, and consider a smaller Arabic model or the native (Core ML) path.
- The 14.8 MB `ort-wasm-simd-threaded.wasm` (3.9 MB gzip) and an 80 kB worker are separate assets, loaded only when the beta
  engine starts; the main bundle is unaffected.
- The service worker ignores `/models/` (the loader caches parts itself) and keeps `models-*` caches on activation.
- Re-run: `MODEL_PARITY=1 npx vitest run src/platform/acoustic` (node, needs /tmp fixtures from verify step) and the
  browser benchmark `tools/locate2/bench_browser.py` (see its docstring).


## Word spotting (lab iteration 5, Arabic model)

For chanted Masses where the model gets only a few words right (e.g. Abouna Bola Malak), `src/domain/locate2/words.ts`
adds a word-alignment term to the segment evidence (lab "P4 + WS step 4"):

- heard words = the greedy words of each 5 s block (`model.decode`), last 60 s, normalized (no tashkeel; alef/ya/ta
  marbuta/hamza seats folded; Arabic letters only);
- fuzzy lexicon match against today's Arabic + Coptic-in-Arabic-letters words + the season's Fractions: normalized
  Levenshtein ≥ 0.72 (shorter than 3 letters: exact), score idf × (0.5 + 0.5·(sim − 0.72)/0.28);
- Smith–Waterman over the liturgy word sequence (heard-word skip −1, liturgy-word skip −0.15, −0.5 per later heard
  word), best alignment ending in each segment, minus the same words aligned in reversed order;
- evidence += max(0, score − per-part chance level − 5) / 20 (`content/locate/ws-offsets.json`, from
  `tools/locate2/export_lab.py --ws`, learned on the Arabic Masses).

English (en-small) is unchanged. Lab parity (`LOCATE2_WS=1 npx vitest run src/domain/locate2/parity.lab.test.ts`,
≈ 8 min): identical to the lab on all five Masses —

| Mass | spoken find (answered/right/wrong %/median s) | chant find | follow |
|---|---|---|---|
| a_minasamy | 100/100/0/15 | 95/89/10/50 | .92 |
| d_ayad | 75/100/0/50 | 55/100/0/90 | .89 |
| e_yousef | 95/100/0/25 | 80/94/5/90 | .97 |
| h_bm1 (Bola Malak) | 95/95/5/70 | 55/100/0/60 | .84 |
| h_bm1d (same, speaker → room → phone) | 65/100/0/60 | 50/100/0/107.5 | .76 |

Cost in Node: building the lexicon ≈ 40 ms once (≈ 15 k liturgy words, 4.5 k types); an update ≈ 11–20 ms
(first update ≈ 90 ms while the per-word similarity cache fills). The Diagnostics line shows
"words: matched/heard" and the last matched liturgy words.
