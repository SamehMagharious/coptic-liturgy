# Audio tools

Recordings for "play a piece with line highlighting" live in `content/audio/<liturgy>.json`
(schema: `src/domain/audio/schema.ts`) with the audio files in `public/audio/<liturgy>/`.
A cue says when a Coptic line starts; lines are numbered by `splitLines()` in
`src/domain/audio/lines.ts` (`node tools/audio/dump-lines.mjs` prints them).

## auto_cues.py — draft cues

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
