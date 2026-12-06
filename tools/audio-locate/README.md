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
