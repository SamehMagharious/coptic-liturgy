# Import scripts (provenance)

One-time bootstrap that produced `content/liturgies/st-basil.json` from St-Takla.org's Kholagy.

1. Download the pages listed in `urls-basil.txt` and `urls-linked.txt` into `raw/` and `raw2/` (numbered 01.html, 02.html …).
2. `python3 extract.py raw urls-basil.txt pages.json` and the same for `raw2` → `pages2.json`
   (event stream: rubrics, 3-column rows, Arabic | Coptic-Arabic rows).
3. `python3 draft.py pages.json pages2.json draft.json` → blocks with roles (matched against the English/Coptic rows).
4. Add the Gospel introduction page (Arab-Copts-Mass-Book-024) to the draft as `g01`.
5. `python3 build_content.py draft.json ../../content/liturgies/st-basil.json` — the curation manifest:
   page order, sections, role fixes, conditions, and hand-added items (Creed, Lord's Prayer, Hitenies).

After this first import the JSON is the source of truth; edit it directly. Re-running step 5 overwrites manual edits.
