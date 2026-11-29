# Content format

Each liturgy is one JSON file in `content/liturgies/`. The schema is defined in `src/domain/content/schema.ts`; `npm test` validates every file and checks a few liturgical invariants (for example, exactly one Offertory Alleluia applies on any day).

```jsonc
{
  "id": "st-basil",
  "version": 1,
  "title": { "ar": "القداس الباسيلي", "en": "The Liturgy of St. Basil" },
  "sections": [
    {
      "id": "offertory",
      "title": { "ar": "تقديم الحمل", "en": "The Offertory" },
      "items": [
        {
          "id": "alleluia-fai-pe",                 // stable, unique, kebab-case
          "title": { "ar": "…", "en": "Alleluia, This is the day" },
          "kind": "hymn",                          // hymn | response | prayer | reading | litany
          "when": {                                // optional: when this item is said
            "none": ["fast-weekday"],
            "label": { "en": "Sat, Sun, feasts & non-fasting days", "ar": "…" }
          },
          "optional": false,
          "notes": [{ "en": "…", "ar": "…" }],
          "sources": ["https://…"],
          "blocks": [
            { "id": "b0012", "type": "rubric", "ar": "يقول الشعب:" },
            {
              "id": "b0013", "type": "text", "role": "people",   // priest | deacon | people | reader
              "ar": "هلليلويا، هذا هو اليوم …",                   // Arabic
              "copAr": "الليلويا فاي بي بي إيهوؤو …",              // Coptic in Arabic letters
              "en": "Alleluia. This is the day …"                // optional
            }
          ]
        }
      ]
    }
  ]
}
```

## Conditions

`when` = all of: every tag in `all` present, at least one tag in `any` present, no tag in `none` present. `label` is what the user sees on the badge. Conditions can sit on an item or on a single block.

| Tag | Meaning |
|-----|---------|
| `sun` … `sat` | Day of the week |
| `adam-days` / `watos-days` | Sun–Tue / Wed–Sat (tune families) |
| `fast-weekday` | A fasting day that is not a Saturday or Sunday (Wed/Fri outside the Fifty Days and Nativity–Theophany, and Mon–Fri of fasting seasons) |
| `great-lent`, `lent-weekday`, `holy-week`, `jonah-fast` | Lent and related periods (from Coptic Easter) |
| `pascha50` | Easter Sunday through Pentecost |
| `apostles-fast` | Day after Pentecost through 4 Epip |
| `nativity-fast`, `kiahk`, `nativity-theophany` | 16 Hathor–28 Kiahk; the month of Kiahk; 29 Kiahk–11 Tobi |
| `nayrouz` | 1–16 Thout |
| `feast-lord`, `feast-cross`, `feast-mary` | Major and minor feasts of the Lord; feasts of the Cross; main feasts of St. Mary |
| `agri-waters`, `agri-seeds`, `agri-airs` | 12 Paoni–9 Paopi; 10 Paopi–10 Tobi; 11 Tobi–11 Paoni |
| `bishop`, `monastery` | Set by the user on the Day screen |

Adding a tag: produce it in `src/domain/calendar/context.ts`, add a test, list it here and in `KNOWN_TAGS` in `content.test.ts`.

## Sources

The St. Basil text was imported from St-Takla.org's Kholagy pages (Arabic + Coptic-Arabic per part), with the Creed from stgeorgesaman.com and madraset-elshamamsa.com, and the Lord's Prayer from madraset-elshamamsa.com. Each item lists its `sources`. The import scripts in `tools/import/` record how the text was extracted; after the first import, edit the JSON directly.

Known gaps (see the roadmap): seasonal variants of the Gospel / Praxis / Catholicon responses, Psalm 150 tunes, the Lenten Offertory hymn and "Entho te ti shori"; the Arabic of the Hitenies was added by the editor; transliteration spellings follow the source and are not yet normalised.
