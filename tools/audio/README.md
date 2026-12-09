# Audio tools

Recordings for "play a piece with line highlighting" live in `content/audio/<liturgy>.json`
(schema: `src/domain/audio/schema.ts`) with the audio files in `public/audio/<liturgy>/`.
A cue says when a Coptic line starts; lines are numbered by `splitLines()` in
`src/domain/audio/lines.ts` (`node tools/audio/dump-lines.mjs` prints them).

## align_cues.py — cues by forced alignment (use this)

```sh
pip install torch torchaudio            # CPU is fine
curl -o ~/.cache/mms/model.pt https://dl.fbaipublicfiles.com/mms/torchaudio/ctc_alignment_mling_uroman/model.pt
python3 tools/audio/align_cues.py --cache /tmp/mms-cache -v     # all "auto" recordings
python3 tools/audio/align_cues.py --only ni-cherubim.ayad --dry-run
```
Meta's MMS multilingual CTC aligner (torchaudio's MMS_FA weights) lays the romanized text
over the audio with Viterbi; a line starts where its first letter is heard. The spoken title
at the start is skipped (it names the hymn and would match line 1). Cantors (Ayad's teaching
tracks) often sing the text more than once, often in Coptic then in Arabic, so passes are added
one at a time while each new pass fits clearly better than the same letters shuffled
("margin"); Arabic passes produce cues with `"lang": "ar"`. Margin < 0.15 → the text isn't in
the recording → falls back to auto_cues; < 0.5 → flagged LOW in the report. Runtime ≈ 0.5×
real time on 2 CPUs for the model (cached with --cache), seconds for the alignment.
Overrides in `cue-overrides.json` also accept `roles`, `langs` (force passes, e.g. `["cop","ar"]`).

Measured: user's by-ear timings (Tai Shori, Ni Cherubim): every line within 1.5 s (auto_cues:
12–58 s off). Whisper word anchors on 13 recordings (105): 63% inside the predicted line vs 4%
for auto_cues.

## auto_cues.py — draft cues (fallback)

```sh
python3 tools/audio/auto_cues.py            # all recordings with cuesSource "auto"
python3 tools/audio/auto_cues.py --only tai-shori.ayad --dry-run -v
```
Needs `ffmpeg`, Python 3 with numpy. ~1 min for 54 recordings. Only `cues` of `"auto"` recordings
change; `"manual"` ones (fixed by hand in the app) are never touched. Prints a confidence report.

How: voice-band energy → singing span (skipping a spoken title such as "لحن ... يقال في ...") →
lines get their share of the span by syllable weight (vowel letters + a phrase-final bonus) → each
boundary snaps to the nearest breath/pause within reach. No speech recognition (it fails on chant).

Per-recording fixes go in `tools/audio/cue-overrides.json`:
```json
{ "ni-saviv.ayad": { "blocks": ["b0123"], "repeat": 2, "start": 11, "end": 260 } }
```
`blocks` = which text blocks the recording sings (default: all; people's blocks for
"Congregation_Responses", deacon's for "Deacon_Responses"); `repeat` = text sung N times in a row;
`start`/`end` = seconds where the text starts/ends (e.g. time only the first pass).

## validate_cues.py — sanity check

`python3 tools/audio/validate_cues.py words.json` compares cues with anchors from Whisper word
timestamps (recognized words aligned in order to the text). Dec 2026, 9 Ayad hymns, 34 anchors:
anchor inside the predicted line 59% (auto) vs 59% (proportional over the singing span) vs 41%
(proportional over the whole file); within 5 s: 68% / 65% / 62%. Snapping to pauses doesn't change
which line is shown, but makes the highlight move when the singer breathes. Most mismatches are
recordings that sing more verses than the app's text (e.g. Gospel Response with saints' verses).
