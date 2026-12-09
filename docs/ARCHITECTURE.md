# Architecture

## Goals

1. Follow the Liturgy of St. Basil in church, saying the people's hymns with Arabic and Coptic-in-Arabic-letters (قبطي معرب) side by side.
2. Show which hymns change with the day, and pick today's automatically.
3. Ship to the web now and to iOS / Android later **from the same code**.
4. Grow to more liturgies (Gregorian, Cyrillic), seasonal hymns (Kiahk, Lent, Pascha), audio and English without a rewrite.

## Decisions

| # | Decision | Why | Alternatives considered |
|---|----------|-----|-------------------------|
| 1 | **Content is data, not code.** Liturgies live in `content/liturgies/*.json`, validated by a zod schema in tests. | Liturgical text will be corrected and extended far more often than the app changes. Non-programmers (deacons, servants) can review JSON diffs. | Hard-coded components; a CMS (premature). |
| 2 | **Web stack: React 19 + TypeScript + Vite.** | Arabic/RTL text shaping and line breaking are excellent in browser engines; the largest ecosystem; fast builds. | Flutter (good RTL, but Dart and a second skill set), React Native (RTL text quirks, layout of long Arabic text is weaker). |
| 3 | **Native apps via Capacitor 8.** The same `dist/` build runs in a native WebView shell. | One codebase for web, iOS and Android; native plugins (keep-awake, preferences, haptics, audio) when needed. | Expo/React Native (rewrite UI), PWA-only (no App Store presence, weaker iOS support). |
| 4 | **Pure domain layer** (`src/domain/`) with no React or browser APIs: calendar, conditions, navigation, content schema. | Unit-testable, reusable in a future server, CLI or content-authoring tool. | Logic inside components. |
| 5 | **Rule engine = tags.** A date (+ user toggles) becomes a set of tags (`sun`, `fast-weekday`, `kiahk`, `bishop` …); every conditional item carries `when: { all/any/none, label }`. | Simple to author, simple to test, explains itself to the user through `label`. | A general expression language (harder to author and validate). |
| 6 | **Calendar arithmetic on day numbers** (Calendrical Calculations algorithms). | Never depends on the device time zone; Coptic dates and Easter are exact and tested. | `Date` objects (time-zone bugs), a calendar library (heavy, unclear Coptic support). |
| 7 | **No state library.** A 40-line external store + `useSyncExternalStore`; storage behind a `KeyValueStore` interface. | Little global state; swap in `@capacitor/preferences` on native without touching UI. | Redux, Zustand (fine later if state grows). |
| 8 | **Lazy-loaded content per liturgy** through `domain/content/repository.ts`. | Adding liturgies does not grow first load; later the repository can fetch updated content and cache it offline. | Bundling everything eagerly. |
| 9 | **Bundled Arabic font** (Noto Naskh Arabic, OFL). | Same rendering offline and on every device. | System fonts (inconsistent Naskh quality on Android). |

## Search

`domain/search.ts` indexes titles and every text block. Matching runs at three strengths, ranked in this order: **phrase** (light Arabic normalisation: hamza/alef forms, tashkeel, ى/ي, ة/ه), **words** (all query words at word starts, any order, allowing attached و ف ب ل ك), and **skeleton** (consonants only, spaces removed, look-alike letters folded: ق/ف, ط/ت, ص/ث/س, ذ/ظ/ز …) for the inconsistent Coptic-Arabic spellings. Every normalised string keeps a map back to the original, so highlights are exact. The index is built in memory per liturgy (~500 blocks, well under a millisecond per query); if content grows to thousands of blocks, move indexing to a Web Worker behind the same interface.

## Audio playback (line-by-line highlight)

- **Data**: `content/audio/<liturgy>.json` (schema `domain/audio/schema.ts`) lists recordings per item: `src` (file under `public/audio/`, served from the app's own origin), cantor, duration and **cues** `{ t, block, line }`. `line` indexes `splitLines(block.copAr)` (`domain/audio/lines.ts`, import-free so tools run it with plain `node`), so tools and app always agree on line numbers. The manifest is lazy-loaded (own chunk).
- **Domain** (`domain/audio/cues.ts`): `cueAt` (binary search), `itemLines`, tap-along (`markNext`, `mergeDraft`: a partial tap-along keeps the automatic cues after the last tap), `effectiveCues` (user timings override the manifest's).
- **Player** (`platform/audio.ts`): one shared `HTMLAudioElement`; time published per animation frame while playing, Media Session for lock-screen/headset controls. `play()` is called inside the tap (iOS gesture rule). Native apps can swap in a Capacitor audio plugin behind `AudioPlayer`.
- **UI**: `ui/playback.tsx` owns the session; the current line is read with a selector returning the cue *index*, so React re-renders only on line changes (the time per frame is only used by `PlayerBar`). During playback the Coptic column renders one tappable line per cue (tap → seek); auto-scroll keeps the line above the player and pauses 4 s after the user scrolls.
- **User timings** (`state/timings.ts`): tap-along results stored per recording on the device; "Share timings" exports `{ recording, cuesSource: "manual", cues }` to paste into `content/audio`.
- **Offline** (`public/sw.js`, registered by `platform/offline.ts` in production web builds only): audio is cache-first; the first play streams while the whole file is cached in the background; cached plays answer `Range` requests with 206 slices (required by iOS Safari). Navigations are network-first with an offline fallback; other files stale-while-revalidate. Bump `audio-v1` / `shell-v1` to invalidate. Service workers don't run in Capacitor's WebView, so native builds get the files from the app bundle (or a download step) instead.

### Tunes (ألحان)
- Each recording has a `tone`: annual (سنوي), joyful (فرايحي), kiahk (كيهكي), lenten (صيامي), palm (شعانيني) or sorrowful (حزايني).
- `domain/calendar/tone.ts` → `toneForDay(ctx)`: one ordered rule table (first match wins) over the calendar tags; rules and sources in docs/TONES.md.
- `domain/audio/repository.ts` → `pickRecording(recordings, dayTone, chosenId)`: the user's explicit choice → the day's tune → annual → first.
  The day is the app's selected day (day picker), not necessarily today.
- A choice made in the player's tune picker is remembered per item for the app session only (in memory); after a reload each item starts from the day's tune again.
- UI: the play chip says which tune will play when an item has several; the player shows the tune (button → picker of all variations, marking the day's tune) and a note when the day's tune has no recording yet.

## Layers

```
content/liturgies/*.json        ← source of truth for text (validated by tests)
tools/import/                   ← one-time import scripts (provenance of the text)
src/
  domain/                       ← pure TypeScript, no React
    calendar/coptic.ts          Gregorian ↔ Coptic, Coptic Easter, weekdays
    calendar/context.ts         date → LiturgicalContext { tags, labels }
    conditions.ts               evaluate(when, tags)
    content/schema.ts           zod schema → TS types
    content/repository.ts       lazy loading of liturgies
    navigation.ts               ordering + "next item said today"
    search.ts                   index + 3-strength matching (phrase → words → consonant skeleton)
    audio/                      recordings manifest, line splitter, cue logic
  platform/                     ← the only code that touches device APIs
    storage.ts                  KeyValueStore (web: localStorage; native: Preferences)
    wakeLock.ts                 keep the screen on
    audio.ts                    AudioPlayer over HTMLAudioElement + Media Session
    offline.ts                  service worker registration, "saved offline" checks
  state/settings.ts             persisted settings store
  state/timings.ts              the user's tap-along line timings
  i18n/strings.ts               UI strings (English / Arabic)
  ui/                           React components and CSS
```

Dependency rule: `ui → state, domain, platform`; `domain → nothing`. Tests live next to the code (`*.test.ts`).

## Packaging for iOS and Android

```bash
npm run build
npx cap add ios        # once; needs Xcode on a Mac
npx cap add android    # once; needs Android Studio
npm run cap:sync       # after every web build
npm run cap:ios        # opens Xcode → run on device / archive for the App Store
npm run cap:android    # opens Android Studio → run / build an AAB for Play
```

Recommended native plugins when the shells are added:

- `@capacitor/preferences` → implement `KeyValueStore` with it.
- `@capacitor-community/keep-awake` → implement `setKeepAwake` on native (the Web Wake Lock API is not available in every WebView).
- `@capacitor/status-bar`, `@capacitor/splash-screen` → match the light/dark theme.

## Roadmap

1. **Seasonal hymn library.** Many items exist in seasonal variants (Gospel response, Praxis response, Psalm 150 endings, Fraction prayers). Add `content/hymns/*.json` with variants keyed by condition, and let a liturgy item reference a *slot* (`"slot": "gospel-response"`); the resolver picks the variant for the day. The current single-variant items keep working.
2. **Coptic script column** (`cop` field already reserved in the schema) and full English.
3. **Audio**: attach recordings per item (`audio` field) for learning the tunes; play offline on native.
4. **Gregorian and Cyrillic liturgies**: add files + register them in `repository.ts`.
5. **Content review workflow**: a page listing every item with its source link, so servants can proofread and file corrections.
6. **Remote content updates**: version content separately from the app so corrections ship without an App Store release.
7. **"Live" mode**: a deacon's device broadcasts the current item to the congregation (WebSocket service).
