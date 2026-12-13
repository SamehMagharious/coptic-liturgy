import { useCallback, useEffect, useMemo, useState } from "react";
import type { Liturgy } from "../domain/content/schema";
import { loadLiturgy } from "../domain/content/repository";
import { liturgicalContext } from "../domain/calendar/context";
import { toneForDay } from "../domain/calendar/tone";
import { fixedFromIso, todayFixed } from "../domain/calendar/coptic";
import { placeItems, step } from "../domain/navigation";
import { persisted, useSettings } from "../state/settings";
import { STRINGS } from "../i18n/strings";
import { setKeepAwake } from "../platform/wakeLock";
import { AppContext, AppCtx, Reveal } from "./AppContext";
import { ItemCard } from "./ItemCard";
import { TocSheet } from "./TocSheet";
import { SettingsSheet } from "./SettingsSheet";
import { DaySheet, copticDateLabel } from "./DaySheet";
import { SearchSheet } from "./SearchSheet";
import { ListenSheet } from "./ListenSheet";
import { useListen } from "./useListen";
import { useListenBeta } from "./useListenBeta";
import { LibraryContext, NowContext, useAutoScroll, usePlayback } from "./playback";
import { PlayerBar } from "./PlayerBar";

const position = persisted<string | null>("current-item", null);

function scrollToItem(id: string, smooth = true) {
  document.getElementById(`item-${id}`)?.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
}

export function App() {
  const settings = useSettings();
  const [liturgy, setLiturgy] = useState<Liturgy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"toc" | "settings" | "day" | "search" | "listen" | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(() => position.load());

  useEffect(() => {
    loadLiturgy("st-basil").then(setLiturgy, (e) => setError(String(e)));
  }, []);

  const day = useMemo(
    () =>
      liturgicalContext(settings.dateOverride ? fixedFromIso(settings.dateOverride) : todayFixed(), {
        bishop: settings.bishop,
        monastery: settings.monastery,
      }),
    [settings.dateOverride, settings.bishop, settings.monastery],
  );

  const ctx: AppCtx = useMemo(() => {
    const lang = settings.uiLang;
    return { settings, t: STRINGS[lang], day, reveal, L: (x) => (lang === "en" && x.en ? x.en : x.ar) };
  }, [settings, day, reveal]);

  // document-level preferences
  useEffect(() => {
    const root = document.documentElement;
    root.lang = settings.uiLang;
    root.dir = settings.uiLang === "ar" ? "rtl" : "ltr";
    if (settings.theme === "system") delete root.dataset.theme;
    else root.dataset.theme = settings.theme;
    root.style.setProperty("--fs", String(settings.fontScale));
  }, [settings.uiLang, settings.theme, settings.fontScale]);

  useEffect(() => {
    void setKeepAwake(settings.keepAwake);
  }, [settings.keepAwake]);

  const placed = useMemo(() => (liturgy ? placeItems(liturgy, day.tags) : []), [liturgy, day.tags]);

  const select = useCallback((id: string, scroll = false) => {
    setCurrentId(id);
    position.save(id);
    if (scroll) requestAnimationFrame(() => scrollToItem(id));
  }, []);

  // restore reading position once content is on screen
  useEffect(() => {
    if (liturgy && currentId) requestAnimationFrame(() => scrollToItem(currentId, false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liturgy]);

  const listen = useListen({ liturgy, placed, currentId, onMove: (id) => select(id, true) });
  const beta = useListenBeta({ liturgy, placed, day, massLang: settings.massLang, currentId, onMove: (id) => select(id, true) });
  const following =
    (listen.state.mode === "follow" && (listen.state.phase === "listening" || listen.state.phase === "starting")) ||
    (beta.state.mode === "follow" && (beta.state.phase === "listening" || beta.state.phase === "preparing"));
  // one "are we at …?" question at a time, from whichever engine is following
  const ask = listen.state.ask ?? beta.state.ask;
  const dismissAsk = () => {
    listen.dismissAsk();
    beta.dismissAsk();
  };

  const openResult = (itemId: string, blockId: string | null) => {
    setSheet(null);
    setReveal({ itemId, blockId });
    setCurrentId(itemId);
    position.save(itemId);
    // wait for the revealed item/block to render, then bring the match into view
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = (blockId && document.getElementById(`blk-${blockId}`)) || document.getElementById(`item-${itemId}`);
        el?.scrollIntoView({ block: blockId ? "center" : "start", behavior: "smooth" });
      }),
    );
  };

  const go = (dir: 1 | -1) => {
    const id = step(placed, currentId, dir);
    if (id) select(id, true);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !sheet && (e.target as HTMLElement)?.tagName !== "INPUT")) {
        e.preventDefault();
        setSheet("search");
        return;
      }
      if (sheet || (e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "ArrowDown" || e.key === "j") go(1);
      if (e.key === "ArrowUp" || e.key === "k") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const dayTone = useMemo(() => toneForDay(day), [day]);
  const playback = usePlayback({
    liturgyTitle: ctx.L(liturgy?.title ?? { ar: "", en: "" }),
    L: ctx.L,
    cantorName: (k) => {
      const c = playback.library.manifest?.cantors[k];
      return c ? ctx.L(c) : k;
    },
    dayTone,
  });
  useAutoScroll(playback.now.cue, !!playback.session && playback.session.timing === "off");

  const t = ctx.t;
  const current = placed.find((p) => p.item.id === currentId);
  const dayChip = day.labels[0] ? ctx.L(day.labels[0]) : t.weekdays[day.weekday];
  const isOtherDay = settings.dateOverride != null && fixedFromIso(settings.dateOverride) !== todayFixed();

  return (
    <AppContext.Provider value={ctx}>
      <LibraryContext.Provider value={playback.library}>
      <NowContext.Provider value={playback.now}>
      <header className="appbar">
        <button className="icon-btn" onClick={() => setSheet("toc")} aria-label={t.contents}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M4 6h16M4 12h16M4 18h10" />
          </svg>
        </button>
        <div className="brand">
          <span className="cross" aria-hidden>
            <svg viewBox="0 0 24 24">
              <path d="M10 2h4v4h4v-2h2v8h-2v-2h-4v12h-4V10H6v2H4V4h2v2h4z" />
            </svg>
          </span>
          <span className="brand-name">{t.appTitle}</span>
        </div>
        <button className={`day-chip${isOtherDay ? " other" : ""}`} onClick={() => setSheet("day")}>
          <span className="dc-main">{dayChip}</span>
          <span className="dc-sub">{copticDateLabel(day.coptic, settings.uiLang)}</span>
        </button>
        <button className={`icon-btn${following ? " live" : ""}`} onClick={() => setSheet("listen")} aria-label={t.listen}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        </button>
        <button className="icon-btn" onClick={() => setSheet("search")} aria-label={t.search}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4.5 4.5" />
          </svg>
        </button>
        <button className="icon-btn" onClick={() => setSheet("settings")} aria-label={t.settings}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M3 19L8.5 5h1L15 19M5.2 14h7.6M15.5 19l3-8 3 8M16.4 16.6h4.2" />
          </svg>
        </button>
      </header>

      <main className={`reader${playback.session ? " with-player" : ""}`}>
        {error && <p className="error">{error}</p>}
        {!liturgy && !error && <p className="loading">…</p>}
        {liturgy &&
          liturgy.sections.map((section) => (
            <section key={section.id} className="section" aria-labelledby={`sec-${section.id}`}>
              <h2 className="section-title" id={`sec-${section.id}`}>
                <span>{ctx.L(section.title)}</span>
                {settings.uiLang === "en" && <span className="st-ar">{section.title.ar}</span>}
              </h2>
              {placed
                .filter((p) => p.section.id === section.id)
                .map((p) => (
                  <ItemCard key={p.item.id} placed={p} current={p.item.id === currentId} onSelect={select} />
                ))}
            </section>
          ))}
        {liturgy && (
          <footer className="colophon">
            <p>
              {t.sources}:{" "}
              <a href={liturgy.sources?.url} target="_blank" rel="noreferrer">
                {liturgy.sources?.primary}
              </a>
            </p>
          </footer>
        )}
      </main>

      {playback.session && playback.library.manifest && (
        <PlayerBar session={playback.session} actions={playback.actions} manifest={playback.library.manifest} />
      )}

      <nav className="followbar" aria-label="Follow">
        <button className="fb-btn" onClick={() => go(-1)} aria-label={t.prev}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M6 15l6-6 6 6" />
          </svg>
        </button>
        <button className="fb-now" onClick={() => (currentId ? scrollToItem(currentId) : go(1))}>
          <span className="fb-label">
            {following && <span className="live-dot" aria-hidden />}
            {following ? t.following : t.nowAt}
          </span>
          <span className="fb-title">{current ? ctx.L(current.item.title) : "—"}</span>
        </button>
        <button className="fb-btn" onClick={() => go(1)} aria-label={t.next}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      </nav>

      <TocSheet
        open={sheet === "toc"}
        onClose={() => setSheet(null)}
        placed={placed}
        currentId={currentId}
        onJump={(id) => {
          setSheet(null);
          select(id, true);
        }}
      />
      <SettingsSheet open={sheet === "settings"} onClose={() => setSheet(null)} />
      <DaySheet open={sheet === "day"} onClose={() => setSheet(null)} />
      {ask && (
        <div className="ask-banner" role="status">
          <span>
            {t.areWeAt} <strong>{(() => { const p = placed.find((x) => x.item.id === ask); return p ? ctx.L(p.item.title) : ""; })()}</strong>?
          </span>
          <button className="btn" onClick={() => { select(ask, true); dismissAsk(); }}>{t.yes}</button>
          <button className="btn ghost-inline" onClick={dismissAsk}>{t.no}</button>
        </div>
      )}
      <ListenSheet
        open={sheet === "listen"}
        onClose={() => setSheet(null)}
        listen={listen}
        beta={beta}
        placed={placed}
        currentId={currentId}
        onGo={(id) => {
          setSheet(null);
          select(id, true);
        }}
      />
      <SearchSheet open={sheet === "search"} onClose={() => setSheet(null)} liturgy={liturgy} onOpenResult={openResult} />
      </NowContext.Provider>
      </LibraryContext.Provider>
    </AppContext.Provider>
  );
}
