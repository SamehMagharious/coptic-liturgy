# Tunes (ألحان) by day

Coptic hymns keep their words but change melody with the occasion. Playback picks the
recording in the day's tune (`src/domain/calendar/tone.ts`, first matching rule wins) and falls
back to the annual recording when a hymn has none in that tune; the player lists the other tunes.

## Rules

| Tune | Days (app rule) | Source |
|---|---|---|
| Palm Sunday — شعانيني | Palm Sunday; both Feasts of the Cross (17–19 Thout, 10 Paremhat) | [1] "Palm Sunday (Hosanna): Palm Sunday and the two celebrations of the Feast of the Cross"; tasbeha files its Cross-feast hymns as "Palm Sunday tune" [4] |
| Sorrowful — حزايني | Holy Week, Monday to Good Friday | [1] "Holy Week and funerals"; user's note. Bright Saturday mixes joyful and annual tunes [4] (e.g. "Pauline – Part Joyous and Part Annual Tune"), so it gets no single tune (annual) |
| Joyful — فرايحي | Feasts of the Lord (7 major, 7 minor); Holy Fifty Days; 1–16 Thout (Nayrouz until the Cross); 29 Kiahk–6 Tobi; 11–13 Tobi | [1] "Seven Major and Seven Minor Feasts of the Lord, the Holy 50 days, Nayrouz, & Matrimony"; [2] "1st to the 16th of Tout … joyful tune"; [3] Nayrouz to the Cross; user's note (Nativity to Circumcision) |
| Kiahk — كيهكي | Month of Kiahk (to 28 Kiahk) | [1] advent season; [5] in Kiahk only the Psalm and communion hymns are in the Kiahk tune, every day — other hymns stay annual (the fallback) |
| Lenten — صيامي | Great Lent (weekdays and weekends); Fast of Nineveh and the Feast of Jonah | [1] "Great Lent and the Fast and Feast of Jonah, with one version for weekdays and another for weekends" |
| Annual — سنوي | Every other day | [1], user's note |

Not separate tunes here: the "great" (الكبير) versions of some responses (feasts / bishop present)
and the Adam (Sun–Tue) / Watos (Wed–Sat) melody families [6].

## Which St. Basil hymns change (recordings in the app)

Only recordings whose words are the app's text were added; the aligner checked the fit
(margin = how much better the text fits than shuffled letters; ≥ 0.5 good).

| Item | Tune | Cantor | Source track | Fit |
|---|---|---|---|---|
| alleluia-je-efmevi | lenten (Lent Sat/Sun) | Ibrahim Ayad | Great Lent – Sat and Sun Liturgy / 01 | 1.24 |
| ni-saviv | joyful | Higher Institute | Nativity / 08 Nisavev | 0.43 |
| tai-shori | joyful | Higher Institute | Nativity / 09 Tai Shori | 0.67 |
| tai-shori | sorrowful | Ibrahim Ayad | Holy Week 2000s / 39 Good Friday 6th hour | 1.58 |
| ti-shori | sorrowful | Ibrahim Ayad | Holy Week 2000s / 46 Good Friday 9th hour | 1.71 |
| hitenies | joyful | Gad Lewis | Annual / 12 Hetinis – Festive | 0.47 |
| pauline-bishop | joyful | Higher Institute | Resurrection / 10 Piehmot Ghar | 1.76 |
| synaxarium-trisagion | joyful | Ibrahim Ayad | Resurrection / 03 Agios | 1.36 |
| synaxarium-trisagion | joyful | Gad Lewis | Annual / 18 The Trisagion – Festive | 2.04 |
| synaxarium-trisagion | palm | Ibrahim Ayad | Palm Sunday / 41 Agios – Festive, Long Ending | 1.35 |

Seasonal versions with **different words** (not added; they'd need their own text items):
Praxis response (Kiahk weeks, Resurrection, Cross, Covenant Thursday Paschal), Gospel response
and Aspasmos Adam/Watos (every feast and season), Psalm 150 (festive, Lenten, Kiahk, Cross),
Hitenies for Resurrection / Kiahk / Lent / Jonah (extra seasonal verses), Lenten "Enthote ti
shori", Good Friday Agios. Unverified tune, not added: Bright Saturday Ten-o-ousht and
Erepou esmou (Ayad), Covenant Thursday Agios (Ayad, words match, tune not confirmed).

## Sources

1. Coptic Education, "Hymns" (7th grade liturgy, week 3) — https://app.coptic.education/sundayschool/7thgrade/liturgy/week3hymns
2. Rites of the Feast of Nayrouz — https://mvwcopts.ca/coptic-rites-encyclopedia/rites-of-the-feast-of-nayrouz/
3. St-Takla, Feast of the Nayrouz to the Cross — https://st-takla.org/Feastes-&-Special-Events/Nayrouz-Coptic-New-Year-Eid-El-Nairouz/Coptic-Year-Eid-Al-Nayroz-or-Nairoz-or-Nairuz_04-Feast-of-the-Nayrouz-to-the-Cross.html
4. tasbeha.org media library (folder and track names) — https://tasbeha.org/mp3/Hymns.html
5. Coptic Heritage, The month of Kiahk — https://copticheritage.org/03-month-of-kiahk/
6. St-Takla, Tones of hymns — https://st-takla.org/faith/en/terms/tones-of-hymns.html
