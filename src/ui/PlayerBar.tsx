import { useEffect, useState } from "react";
import type { AudioManifest } from "../domain/audio/schema";
import { formatTime, nextToMark } from "../domain/audio/cues";
import { TONE_ORDER, tonesOf } from "../domain/audio/repository";
import { fixedFromIso, todayFixed } from "../domain/calendar/coptic";
import { player } from "../platform/audio";
import { isSavedOffline, offlineSupported, saveOffline } from "../platform/offline";
import { exportTimings } from "../state/timings";
import { useApp } from "./AppContext";
import { usePlayback, usePlayerState, type PlaybackSession } from "./playback";

type Actions = ReturnType<typeof usePlayback>["actions"];

const RATES = [0.75, 1, 1.25];

const Icon = ({ d, fill }: { d: string; fill?: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden className={fill ? "fill" : undefined}>
    <path d={d} />
  </svg>
);
const PLAY = "M8 5.5v13l11-6.5z";
const PAUSE = "M7 5h3.5v14H7zM13.5 5H17v14h-3.5z";
const BACK = "M11 7l-5 5 5 5M18 7l-5 5 5 5";
const FWD = "M13 7l5 5-5 5M6 7l5 5-5 5";
const CLOSE = "M6 6l12 12M18 6L6 18";
const CLOCK = "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4.5l3 2";
const CHECK = "M5 12.5l4.5 4.5L19 7.5";
const DOWN = "M12 4v11M7 10.5l5 5 5-5M5 20h14";

export function PlayerBar({ session, actions, manifest }: { session: PlaybackSession; actions: Actions; manifest: AudioManifest }) {
  const { t, L, settings } = useApp();
  const st = usePlayerState();
  const [panel, setPanel] = useState(false);
  const [offline, setOffline] = useState<"no" | "yes" | "saving" | "na">("na");
  const [note, setNote] = useState<string | null>(null);
  const rec = session.recording;
  const duration = st.duration || rec.duration;
  const tapping = session.timing === "tapping";
  const next = tapping ? nextToMark(session.lines, session.draft) : null;
  const nextText = next ? session.lines.find((l) => l.block === next.block && l.line === next.line)?.text : null;

  useEffect(() => {
    if (!offlineSupported()) return setOffline("na");
    let live = true;
    const check = () => isSavedOffline(rec.src).then((v) => live && setOffline((o) => (o === "saving" && !v ? o : v ? "yes" : "no")));
    void check();
    const id = window.setInterval(check, 8000); // the service worker caches it during the first play
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [rec.src]);

  useEffect(() => {
    if (!note) return;
    const id = window.setTimeout(() => setNote(null), 2500);
    return () => window.clearTimeout(id);
  }, [note]);

  const cantor = manifest.cantors[rec.cantor];
  const [picker, setPicker] = useState(false);
  const multiTone = tonesOf(session.recordings).length > 1;
  const isOtherDay = settings.dateOverride != null && fixedFromIso(settings.dateOverride) !== todayFixed();
  const dayTuneLabel = isOtherDay ? t.daysTune : t.todaysTune;
  const ordered = [...session.recordings].sort(
    (a, b) => TONE_ORDER.indexOf(a.tone) - TONE_ORDER.indexOf(b.tone),
  );
  const share = async () => {
    const json = exportTimings(rec.id, session.cues);
    try {
      if (navigator.share) {
        await navigator.share({ title: `${rec.id} timings`, text: json });
        return;
      }
    } catch {
      /* cancelled, or share not allowed: fall back to the clipboard */
    }
    try {
      await navigator.clipboard.writeText(json);
      setNote(t.copied);
    } catch {
      setNote(json.slice(0, 120));
    }
  };

  const noCues = !tapping && session.cues.length === 0;

  return (
    <section className={`player${tapping ? " tapping" : ""}`} aria-label={t.recordings}>
      <div className="pl-head">
        <div className="pl-titles">
          <span className="pl-title">{L(session.item.title)}</span>
          <span className="pl-sub">
            {cantor && L(cantor)}
            <span className="pl-credit"> · {L(manifest.credit)}</span>
          </span>
          {(multiTone || session.recordings.length > 1) && (
            <button
              className={`pl-tune${picker ? " on" : ""}`}
              onClick={() => setPicker(!picker)}
              aria-expanded={picker}
              aria-label={`${t.tunes}: ${t.toneLabel(rec.tone)}`}
            >
              {t.toneLabel(rec.tone)}
              <span aria-hidden> ▾</span>
            </button>
          )}
        </div>
        <button className="pl-icon" onClick={actions.close} aria-label={t.closePlayer}>
          <Icon d={CLOSE} />
        </button>
      </div>

      {!session.toneMatched && session.recording.tone !== session.dayTone && (
        <p className="pl-note pl-tone-note">{t.noToneYet(session.dayTone, rec.tone)}</p>
      )}

      {picker && !tapping && (
        <ul className="pl-tunes" aria-label={t.tunes}>
          {ordered.map((r) => {
            const c = manifest.cantors[r.cantor];
            return (
              <li key={r.id}>
                <button
                  className={`pl-tune-opt${r.id === rec.id ? " on" : ""}`}
                  aria-pressed={r.id === rec.id}
                  onClick={() => {
                    setPicker(false);
                    if (r.id !== rec.id) actions.chooseRecording(r.id);
                  }}
                >
                  <span className="pl-tune-name">{t.toneLabel(r.tone)}</span>
                  <span className="pl-tune-sub">
                    {t.toneWhen[r.tone]}
                    {c && ` · ${L(c)}`}
                  </span>
                  {r.tone === session.dayTone && <span className="badge pl-tune-today">{dayTuneLabel}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="pl-seek">
        <span className="pl-time">{formatTime(st.t)}</span>
        <input
          type="range"
          min={0}
          max={Math.max(1, duration)}
          step={0.1}
          value={Math.min(st.t, duration)}
          onChange={(e) => player.seek(Number(e.target.value))}
          aria-label={t.seek}
          disabled={tapping}
          style={{ "--p": `${(100 * Math.min(st.t, duration)) / Math.max(1, duration)}%` } as React.CSSProperties}
        />
        <span className="pl-time">{formatTime(duration)}</span>
      </div>

      {tapping ? (
        <div className="pl-tap">
          <p className="pl-next" dir="rtl" lang="ar">
            {nextText ? (
              <>
                <span className="pl-next-label">{t.nextUp}:</span> {nextText}
              </>
            ) : (
              t.allMarked
            )}
          </p>
          <button className="pl-tapbtn" onClick={actions.tap} disabled={!next}>
            {t.nextLine}
            <span className="pl-count">
              {session.draft.length}/{session.lines.length}
            </span>
          </button>
          <div className="pl-row">
            <button className="pl-text" onClick={actions.undo} disabled={!session.draft.length}>
              {t.undo}
            </button>
            <button className="pl-text" onClick={actions.startTapping}>
              {t.restart}
            </button>
            <button className="pl-text" onClick={actions.cancelTapping}>
              {t.cancel}
            </button>
            <button className="btn" onClick={actions.saveTapping} disabled={!session.draft.length}>
              {t.saveTimings}
            </button>
          </div>
        </div>
      ) : (
        <div className="pl-controls">
          <button className="pl-icon" onClick={() => player.skip(-10)} aria-label={t.back10}>
            <Icon d={BACK} />
          </button>
          <button className="pl-main" onClick={() => player.toggle()} aria-label={st.playing ? t.pause : t.play}>
            {st.loading && st.playing ? <span className="spinner" aria-hidden /> : <Icon d={st.playing ? PAUSE : PLAY} fill />}
          </button>
          <button className="pl-icon" onClick={() => player.skip(10)} aria-label={t.fwd10}>
            <Icon d={FWD} />
          </button>
          <button
            className="pl-rate"
            onClick={() => player.setRate(RATES[(RATES.indexOf(st.rate) + 1) % RATES.length] ?? 1)}
            aria-label={t.speed}
          >
            {st.rate}×
          </button>
          <button className={`pl-icon${panel ? " on" : ""}`} onClick={() => setPanel(!panel)} aria-label={t.timings} aria-expanded={panel}>
            <Icon d={CLOCK} />
          </button>
          {offline !== "na" && (
            <button
              className={`pl-icon${offline === "yes" ? " ok" : ""}`}
              disabled={offline !== "no"}
              onClick={async () => {
                setOffline("saving");
                setOffline((await saveOffline(rec.src)) ? "yes" : "no");
              }}
              aria-label={offline === "yes" ? t.savedOffline : t.saveOffline}
              title={offline === "yes" ? t.savedOffline : t.saveOffline}
            >
              {offline === "saving" ? <span className="spinner" aria-hidden /> : <Icon d={offline === "yes" ? CHECK : DOWN} />}
            </button>
          )}
        </div>
      )}

      {!tapping && (panel || noCues) && (
        <div className="pl-panel">
          <p className="pl-note">
            {noCues ? t.noTimings : session.hasSaved ? t.yourTimings : t.autoTimings}
          </p>
          <div className="pl-row">
            <button className="btn" onClick={actions.startTapping}>
              {t.timeLines}
            </button>
            {session.cues.length > 0 && (
              <button className="pl-text" onClick={share}>
                {t.shareTimings}
              </button>
            )}
            {session.hasSaved && (
              <button className="pl-text" onClick={actions.resetTimings}>
                {t.resetAuto}
              </button>
            )}
          </div>
        </div>
      )}
      {st.error && <p className="pl-error">{t.playError}</p>}
      {note && <p className="pl-note toast">{note}</p>}
    </section>
  );
}
