# Audio locate experiment (Dec 2026)

Question: can the phone's own speech recognizer, set to Arabic, tell which part of the
St. Basil liturgy is being prayed, including the Coptic hymns, by matching what it writes
against the app's Arabic and Coptic-in-Arabic-letters text?

## Setup
- Audio: two full St. Basil liturgies from tasbeha.org, split into named tracks
  (Bishop Apakir with Cantor Ibrahim Ayad; Fr. Hedra Wadee). ~2 h, 26 tracks. `tracks.txt`.
  Audio files are not committed; download from `https://media.tasbeha.org/mp3/<path>`.
- Ground truth: track name → app items (`labels.py`).
- Recognizer stand-in: Whisper `small` (faster-whisper, int8, CPU), language=ar, greedy,
  20 s clip every 40 s → 259 clips (`transcribe.py`, output `transcripts-whisper-small.jsonl`).
  Phone recognizers (Google on Android, Apple on iOS) should be compared on the same clips.
- Matcher (`matcher.py`): same normalisation as `src/domain/search.ts`; IDF-weighted
  consonant-trigram overlap against each block's Arabic and Coptic-Arabic text.

## Results
Single clip, "Find my place" (candidates = ~20 parts after where you were a few minutes ago):
- 25% of clips produce nothing usable (long melismatic vowels, glitch loops).
- Of clips with speech: top-1 62%, top-3 87% (chance 28%). Without position: 47%.
- Only ~14% of correct matches came from the Coptic text; Arabic prayers carry the signal.
- Extra sound folding (ز=س, ع as vowel, خ=ك, ب=ف) and English indexing: no real change (±3 pts).

Auto-follow over the whole liturgy (`tracker.py`, forward-only, nearby parts preferred):
- Tuned on recording 1: right part shown 80% of clips (within 2 parts 96%).
- Recording 2, not tuned on: 72% (within 2 parts 80%).
- Fragile: about half of nearby settings collapse (stuck at start or runs ahead). A
  "lost → search wider" recovery fixes recording 1 (72–80% for most settings) but can jump
  wrongly on recording 2.

## Conclusions for the design
1. Coptic hymns are mostly not recognized when chanted; the app locates them by order
   (after the last Arabic anchor), not by their words. Syllabic Coptic (Agios, saint names
   in the Commemoration, short responses) sometimes matches.
2. Ship "Find my place" first: listen ~20–40 s, show the top 3 nearby parts, user taps.
3. Auto-follow only for small forward steps; ask before any jump > 3 parts; tapping a part
   always resets the position.
4. Next experiment: same clips through the real phone recognizers, plus recordings from the
   user's own church.

Run: `python3 evaluate.py transcripts-whisper-small.jsonl ../../content/liturgies/st-basil.json`,
`python3 grid.py`, `python3 tracker.py hedra`.

## Experiment 2 (Dec 2026): English Mass, longer listening, belief tracking, audio matching

Added: Fr. Anthony Hanna's St. Basil Liturgy in English (`tracks_en.txt`, 331 clips, Whisper `en`),
continuous 20 s clips for the two Arabic recordings, `matcher2.py` (English word matching with
thee/thou folding), `hmm.py` (belief over all parts instead of one guess), `exp2.py`.

| | Arabic clear (Ayad) | Arabic harder (Hedra) | English |
|---|---|---|---|
| One clip, nearby parts: top-1 / top-3 | 74% / 87% | 55% / 88% | 83% / 90% |
| Listen until confident: answers / right / median wait | 95% / 77% / 40 s | 87% / 78% / 60 s | 81% / 81% / 20 s |
| Same, position unknown | 91% / 84% / 40 s | 82% / 69% / 60 s | 74% / 87% / 40 s |
| Follow along (belief): right / right when confident | 64% / 77% | 56% / 67% | 72% / 96% |

- Longer listening helps most when the position is unknown (Ayad 39% at 20 s → 68% at 2 min); it plateaus after ~1–2 min.
- Belief tracking never collapses (60–76% across 40 settings) unlike the greedy tracker (1–80%).
- English needs the app's English text completed: with today's English (191/281 lines) one-clip top-1 is 63%, with the
  St-Takla English of each part added it is 83%.

Direct audio matching (`audio_match.py`, `hymn_id.py`, 22 people's hymns × 2–3 cantors from tasbeha.org
"Congregation Responses", leave-one-cantor-out):
- Shazam-style landmarks: 100% on the same recording, 14% across singers (chance 15%) — only finds identical recordings.
- Chroma + DTW: 12% of 22 hymns (chance 5%), 27% among nearby hymns (chance 16%).
- Pitch contour + DTW: 20 s → 19% / nearby 41% (top-3 67%); 40 s → 24% / nearby 38% (top-3 72%).
- Conclusion: a real but weak signal; useful only as extra evidence during chanted Coptic hymns, and needs a
  reference recording per hymn shipped with the app.

## Experiment 3 (Dec 2026): Coptic chanted in an English Mass

Tried matching what an English recognizer writes for Coptic ("Aayi Shorim Enubin…", "A-Gaios esheros")
against the app's Coptic text by sound: Arabic and Latin letters folded into shared consonant classes,
then 3–5-gram or Smith–Waterman alignment, using only heard words the app doesn't know as English.

- On the English recording it changed the top part in 10 of 331 clips: 1 better, 9 worse; listen-until-confident
  unchanged (Coptic-heavy tracks: 49% answered / 70% right either way).
- Cause: on chant, the English recognizer mostly invents English ("O my Lord, O my Lord…"), not Coptic-like sounds.
- Decision: not shipped. Modes are "Coptic & Arabic" and "Coptic & English"; chanted Coptic is followed by
  order between the Arabic/English parts that are recognized (belief tracker).
