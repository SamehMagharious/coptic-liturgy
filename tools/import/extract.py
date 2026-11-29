"""Extract an ordered event stream from st-takla Kholagy pages.

Usage: python3 -I extract.py <raw_dir> <urls.txt> <out.json>

Events per page (document order):
  {"t":"rubric","ar":...}                       Arabic rubric / instruction paragraph
  {"t":"tri","en":...,"cop":...,"ar":...}        main 3-column row (English | Coptic font | Arabic)
  {"t":"pair","ar":...,"mu":...}                 "different format" row (Arabic | Coptic in Arabic letters)
  {"t":"link","ar":...,"href":...}               reference to another hymn page
"""
import json
import re
import sys
from urllib.parse import urljoin

from bs4 import BeautifulSoup, NavigableString, Tag

ARABIC = re.compile(r"[؀-ۿ]")


def clean(s: str) -> str:
    s = s.replace("\xa0", " ")
    s = re.sub(r"[ \t\r\f\v]+", " ", s)
    s = re.sub(r" *\n *", "\n", s)
    s = re.sub(r"\n{2,}", "\n", s)
    return s.strip()


def text_with_breaks(el: Tag) -> str:
    for br in el.find_all("br"):
        br.replace_with("\n")
    # paragraphs inside cells -> newlines
    parts = []
    for p in el.find_all("p"):
        p.insert_after("\n")
    parts.append(el.get_text(""))
    return clean("".join(parts))


def extract_page(html: str, base_url: str):
    soup = BeautifulSoup(html, "lxml")
    body = soup.find(id="bodytext")
    if body is None:
        return {"title": None, "events": []}
    h1 = body.find("h1")
    title = clean(h1.get_text(" ")) if h1 else None
    if h1:
        h1.decompose()
    # drop footer nav and everything after it
    nav = body.find("table", class_="toccolours")
    if nav:
        for sib in list(nav.find_all_next()):
            if isinstance(sib, Tag):
                sib.decompose()
        nav.decompose()
    # drop "different format" headers and site banner
    for h6 in body.find_all("h6"):
        h6.decompose()
    first_p = body.find("p")
    if first_p and "كتاب الخولاجي" in first_p.get_text():
        first_p.decompose()

    events = []
    seen_tables = set()

    def handle_table(tbl: Tag):
        for tr in tbl.find_all("tr"):
            tds = tr.find_all("td", recursive=False)
            classes = [" ".join(td.get("class") or []) for td in tds]
            if any("englishtext" in c for c in classes):
                row = {"t": "tri", "en": "", "cop": "", "ar": ""}
                for td, c in zip(tds, classes):
                    if "englishtext" in c:
                        row["en"] = text_with_breaks(td)
                    elif "coptictext" in c:
                        row["cop"] = text_with_breaks(td)
                    elif "arabictext" in c:
                        row["ar"] = text_with_breaks(td)
                if row["en"] or row["cop"] or row["ar"]:
                    events.append(row)
            elif len(tds) == 2:
                a, b = (text_with_breaks(td) for td in tds)
                if a or b:
                    events.append({"t": "pair", "ar": a, "mu": b})
            elif len(tds) == 1:
                td = tds[0]
                for a in td.find_all("a", href=True):
                    events.append({"t": "link", "ar": clean(a.get_text(" ")), "href": urljoin(base_url, a["href"])})
                txt = text_with_breaks(td)
                if txt and ARABIC.search(txt):
                    events.append({"t": "rubric", "ar": txt})
            elif len(tds) > 2:
                vals = [text_with_breaks(td) for td in tds]
                vals = [v for v in vals if v]
                if vals:
                    events.append({"t": "multi", "cells": vals})

    for el in body.descendants:
        if not isinstance(el, Tag):
            continue
        if el.name == "table":
            if any(id(p) in seen_tables for p in el.parents):
                continue
            seen_tables.add(id(el))
            handle_table(el)
        elif el.name == "p":
            if el.find_parent("table"):
                continue
            for a in el.find_all("a", href=True):
                t = clean(a.get_text(" "))
                if t and "st-takla.org/\"" not in a["href"] and a["href"].rstrip("/") != "https://st-takla.org":
                    events.append({"t": "link", "ar": t, "href": urljoin(base_url, a["href"])})
            txt = clean(el.get_text(" "))
            if txt and ARABIC.search(txt):
                events.append({"t": "rubric", "ar": txt})
    return {"title": title, "events": events}


def main():
    raw_dir, urls_path, out = sys.argv[1:4]
    urls = open(urls_path, encoding="utf-8").read().split()
    pages = []
    for i, url in enumerate(urls, 1):
        b = open(f"{raw_dir}/{i:02d}.html", "rb").read()
        m = re.search(rb"charset=([\w-]+)", b)
        enc = m.group(1).decode() if m else "utf-8"
        html = b.decode(enc, errors="replace")
        page = extract_page(html, url)
        page["n"] = i
        page["url"] = url
        pages.append(page)
    json.dump(pages, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
