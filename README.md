# Coptic Liturgy — St. Basil

Follow the Coptic Orthodox Liturgy of St. Basil and say the hymns along with the congregation: **Arabic and Coptic written in Arabic letters (قبطي معرب) side by side**, with the hymns that change by day, season, fast or feast picked automatically for the selected date.

## Features

- Whole Liturgy of St. Basil: Offertory → Liturgy of the Word → Litanies & Creed → Reconciliation → Anaphora → Intercessions → Commemoration → Fraction & Communion (76 parts, 484 text blocks).
- People's parts highlighted in gold; priest and deacon parts labelled.
- Conditional hymns carry a badge (e.g. *Fasting weekdays*, *When a bishop is present*, *Watos days*). "Show today's" hides the ones not said today; "Show all" shows everything.
- Coptic calendar built in: Coptic date, Coptic Easter, Great Lent, Holy Fifty Days, Nativity Fast, Kiahk, Apostles' Fast, Wednesday/Friday fasts, agricultural seasons. Pick another date to prepare ahead.
- Follow-along bar: ▲ / ▼ moves to the previous / next part said today; tap any title to mark where you are. Position is remembered.
- Search (🔍 in the top bar, or `/` / Ctrl+K): titles, Arabic, Coptic-Arabic and English. Coptic-Arabic spellings are matched loosely (اوشت finds أوأوشت, إيقول finds إيفول); results show highlighted snippets, can be limited to the people's parts, and open straight to the matching line, even for hymns not said today. Recent searches are remembered.
- Display options: columns (Arabic, Coptic-Arabic, English where available), side-by-side or stacked, text size, light/dark, rubrics folded/shown/hidden, "focus on the people's parts", keep screen on, English or Arabic interface.
- Works offline once loaded; bundled Arabic font.

## Develop

```bash
npm install
npm run dev            # http://localhost:5173
npm test               # domain + content validation tests
npm run build          # dist/ (web hosting & Capacitor)
npm run build:single   # dist-single/index.html — one self-contained file
```

## iOS / Android

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#packaging-for-ios-and-android). Short version: `npm run build && npx cap add ios && npx cap add android && npm run cap:sync`.

## Docs

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — decisions, layers, packaging, roadmap
- [docs/CONTENT.md](docs/CONTENT.md) — content format, condition tags, sources, known gaps

## Licence of the text

Liturgical texts are the Church's. The St. Basil text was gathered from St-Takla.org (see each item's `sources`); please keep attribution when redistributing.
