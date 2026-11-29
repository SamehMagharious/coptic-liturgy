import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { Liturgy } from "../domain/content/schema";
import { buildIndex, Hit, search } from "../domain/search";
import { evaluate } from "../domain/conditions";
import { persisted } from "../state/settings";
import { useApp } from "./AppContext";
import { Sheet } from "./Sheet";

const recentStore = persisted<string[]>("recent-searches", []);
const MAX_RECENT = 6;

interface Props {
  open: boolean;
  onClose: () => void;
  liturgy: Liturgy | null;
  onOpenResult: (itemId: string, blockId: string | null) => void;
}

/** Snippet with highlighted ranges (merged so overlaps never break the markup). */
function Highlighted({ text, ranges }: { text: string; ranges: [number, number][] }) {
  const merged: [number, number][] = [];
  for (const r of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  const parts: React.ReactNode[] = [];
  let pos = 0;
  merged.forEach(([s, e], i) => {
    if (s > pos) parts.push(text.slice(pos, s));
    parts.push(<mark key={i}>{text.slice(s, e)}</mark>);
    pos = e;
  });
  parts.push(text.slice(pos));
  return <>{parts}</>;
}

export function SearchSheet({ open, onClose, liturgy, onOpenResult }: Props) {
  const { t, L, day } = useApp();
  const [query, setQuery] = useState("");
  const [peopleOnly, setPeopleOnly] = useState(false);
  const [recent, setRecent] = useState<string[]>(() => recentStore.load());
  const input = useRef<HTMLInputElement>(null);
  const deferred = useDeferredValue(query);

  const index = useMemo(() => (liturgy ? buildIndex(liturgy) : null), [liturgy]);
  const results = useMemo(
    () => (index ? search(index, deferred, { peopleOnly }) : []),
    [index, deferred, peopleOnly],
  );

  useEffect(() => {
    if (open) requestAnimationFrame(() => input.current?.select());
  }, [open]);

  const remember = (q: string) => {
    const v = q.trim();
    if (v.length < 2) return;
    const next = [v, ...recent.filter((r) => r !== v)].slice(0, MAX_RECENT);
    setRecent(next);
    recentStore.save(next);
  };

  const openHit = (itemId: string, hit: Hit | undefined) => {
    remember(query);
    onOpenResult(itemId, hit?.blockId ?? null);
  };

  const fieldLabel = (h: Hit) =>
    h.field === "ar" ? t.arabic : h.field === "copAr" ? t.copAr : h.field === "en" ? t.english : "";

  const trimmed = deferred.trim();

  return (
    <Sheet open={open} title={t.search} onClose={onClose} side="full">
      <form
        className="search-form"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const first = results[0];
          if (first) openHit(first.item.id, first.hits.find((h) => h.blockId));
        }}
      >
        <div className="search-box">
          <svg viewBox="0 0 24 24" aria-hidden>
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4.5 4.5" />
          </svg>
          <input
            id="search-input"
            ref={input}
            type="search"
            dir="auto"
            value={query}
            placeholder={t.searchPlaceholder}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            enterKeyHint="search"
            aria-label={t.search}
          />
        </div>
        <label className="chip-toggle" htmlFor="people-only">
          <input id="people-only" type="checkbox" checked={peopleOnly} onChange={(e) => setPeopleOnly(e.target.checked)} />
          <span>{t.peopleOnly}</span>
        </label>
      </form>

      {!trimmed && (
        <div className="search-empty">
          <p className="hint">{t.searchHint}</p>
          {recent.length > 0 && (
            <>
              <h3 className="field-label">{t.recent}</h3>
              <div className="recent">
                {recent.map((r) => (
                  <button key={r} className="recent-chip" dir="auto" onClick={() => setQuery(r)}>
                    {r}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {trimmed && (
        <p className="result-count" aria-live="polite">
          {results.length ? t.results(results.length) : t.noResults}
        </p>
      )}

      <ol className="results">
        {results.map((r) => {
          const active = evaluate(r.item.when, day.tags);
          const bodyHits = r.hits.filter((h) => h.field !== "title").slice(0, 2);
          return (
            <li key={r.item.id} className="result">
              <button className="result-head" onClick={() => openHit(r.item.id, bodyHits[0])}>
                <span className="r-title">{L(r.item.title)}</span>
                <span className="r-meta">
                  {L(r.section.title)}
                  {!active && <span className="mini off">{t.notToday}</span>}
                </span>
              </button>
              {bodyHits.map((h, i) => (
                <button key={i} className="hit" onClick={() => openHit(r.item.id, h)}>
                  <span className="hit-meta">
                    {h.role && <span className={`hit-role role-${h.role}`}>{t[h.role]}</span>}
                    <span>{fieldLabel(h)}</span>
                    {h.strength === "skeleton" && <span className="approx">· {t.approx}</span>}
                  </span>
                  <span className={`hit-text f-${h.field}`} dir={h.field === "en" ? "ltr" : "rtl"}>
                    <Highlighted text={h.snippet} ranges={h.ranges} />
                  </span>
                </button>
              ))}
            </li>
          );
        })}
      </ol>
    </Sheet>
  );
}
