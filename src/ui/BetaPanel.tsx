/** Find my place — beta (on-device) engine controls, shown inside the ListenSheet. */
import { useEffect, useState } from "react";
import type { PlacedItem } from "../domain/navigation";
import { settingsStore } from "../state/settings";
import { useApp } from "./AppContext";
import { Segmented, Toggle } from "./controls";
import { MODEL_BYTES, MODEL_FOR_LANG, type useListenBeta } from "./useListenBeta";

interface Props {
  beta: ReturnType<typeof useListenBeta>;
  placed: PlacedItem[];
  currentId: string | null;
  onGo: (itemId: string) => void;
}

export function BetaPanel({ beta, placed, currentId, onGo }: Props) {
  const { settings: s, t, L } = useApp();
  const st = beta.state;
  const [anywhere, setAnywhere] = useState(!currentId);
  const lang = s.massLang;
  const modelId = MODEL_FOR_LANG[lang];
  const cached = st.cached[modelId];
  const title = (id: string) => {
    const p = placed.find((x) => x.item.id === id);
    return p ? L(p.item.title) : id;
  };
  const active = st.phase === "preparing" || st.phase === "listening";
  const following = active && st.mode === "follow";
  const mm = `${Math.floor(st.seconds / 60)}:${String(st.seconds % 60).padStart(2, "0")}`;
  const mb = Math.round(MODEL_BYTES[modelId] / 1e6);
  const langName = lang === "ar" ? t.modelArabic : t.modelEnglish;
  const loc = st.loc;

  // a crash (e.g. out of memory) falls back to the standard engine
  useEffect(() => {
    if (st.error === "crashed") settingsStore.update({ listenEngine: "standard" });
  }, [st.error]);

  const errText =
    st.error === "not_granted"
      ? t.micDenied
      : st.error === "mic_ended"
        ? t.micEnded
        : st.error === "crashed"
          ? t.betaCrashed
          : st.error
            ? t.modelFailed
            : null;

  const levelPct = Math.max(0, Math.min(100, ((st.level + 70) / 60) * 100));

  return (
    <>
      <p className="hint">{t.betaIntro}</p>
      <div className="field">
        <span className="field-label">{t.massLang}</span>
        <Segmented
          id="mass-lang"
          value={s.massLang}
          onChange={(v) => {
            if (active) beta.stop();
            settingsStore.update({ massLang: v });
          }}
          options={[
            { value: "ar", label: t.massArabic },
            { value: "en", label: t.massEnglish },
          ]}
        />
      </div>
      {st.lowMemory && lang === "ar" && <p className="fine warn-note">{t.lowMemoryWarn}</p>}

      {cached === false && !st.download && (
        <div className="answer download-card">
          <span className="field-label">{t.downloadTitle}</span>
          <p className="fine">{t.downloadBody(langName, mb)}</p>
          <button className="btn" onClick={() => beta.download(lang)}>
            {t.downloadBtn} · {mb} MB
          </button>
        </div>
      )}
      {st.download && (
        <div className="download-card">
          <span className="field-label">{t.downloading}</span>
          <span className="cand-bar wide" aria-hidden>
            <span style={{ width: `${Math.round((st.download.loaded / st.download.total) * 100)}%` }} />
          </span>
          <span className="fine">
            {Math.round(st.download.loaded / 1e6)} / {Math.round(st.download.total / 1e6)} MB
          </span>
        </div>
      )}
      {cached === true && !active && !st.download && <p className="fine">✓ {t.modelReady}</p>}

      {!active && <Toggle id="beta-anywhere" label={t.notSure} checked={anywhere} onChange={setAnywhere} />}
      {!active && !anywhere && currentId && (
        <p className="fine">
          {t.aroundHere}: <strong>{title(currentId)}</strong>
        </p>
      )}

      <div className="mic-row">
        <button
          className={`mic${active ? " on" : ""}`}
          aria-label={active ? t.stopListening : t.startListening}
          disabled={!active && cached !== true}
          onClick={() => (active ? beta.stop() : beta.start("find", lang, anywhere ? null : currentId))}
        >
          <svg viewBox="0 0 24 24" aria-hidden>
            {active ? <rect x="7" y="7" width="10" height="10" rx="2" /> : <path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3" />}
          </svg>
        </button>
        <div className="mic-label">
          <strong>
            {st.phase === "preparing" ? t.preparing : active ? (following ? t.following : t.listening) : t.startListening}
          </strong>
          {active && (
            <span className="mic-time">
              {mm}
              <span className="level" aria-hidden>
                <span style={{ width: `${levelPct}%` }} />
              </span>
            </span>
          )}
        </div>
      </div>

      {errText && <p className="error-note">{errText}</p>}
      {active && st.notHearing && <p className="error-note">{t.notHearing}</p>}
      {active && st.interrupted && (
        <p className="error-note">
          {t.interruptedMsg}{" "}
          <button className="btn ghost-inline" onClick={beta.resume}>
            {t.resume}
          </button>
        </p>
      )}

      {loc && st.phase !== "found" && (
        <div className="beta-status" data-state={loc.kind}>
          {/* the off-script state starts at 50%: don't call it before 20 s of evidence */}
          {(loc.kind === "listening" || (loc.kind === "off-script" && st.seconds < 20)) && <p className="fine">{t.listening}</p>}
          {loc.kind === "off-script" && st.seconds >= 20 && <p className="fine">{t.offScript}</p>}
          {(loc.kind === "probable" || loc.kind === "confirmed") && (
            <p className={loc.kind === "probable" ? "probable" : "confirmed"}>
              {loc.kind === "probable" && <span className="field-label">{t.probably}: </span>}
              <strong>{title(loc.itemId)}</strong>
            </p>
          )}
        </div>
      )}

      {st.phase === "found" && loc && loc.kind === "confirmed" && (
        <div className="answer">
          <span className="field-label">{t.youAreAt}</span>
          <p className="answer-title">{title(loc.itemId)}</p>
          <div className="answer-actions">
            <button className="btn" onClick={() => onGo(loc.itemId)}>
              {t.goThere}
            </button>
            <button
              className="btn ghost-inline"
              onClick={() => {
                onGo(loc.itemId);
                beta.start("follow", lang, loc.itemId);
              }}
            >
              {t.keepFollowing}
            </button>
          </div>
        </div>
      )}

      {st.phase === "unsure" && loc && loc.top.length > 0 && (
        <div className="cands">
          <span className="field-label">{t.notSureYet}</span>
          {loc.top.map((c) => (
            <button key={c.itemId} className="cand" onClick={() => onGo(c.itemId)}>
              <span className="cand-title">{title(c.itemId)}</span>
              <span className="cand-bar" aria-hidden>
                <span style={{ width: `${Math.round(c.conf * 100)}%` }} />
              </span>
              <span className="cand-p">{Math.round(c.conf * 100)}%</span>
            </button>
          ))}
        </div>
      )}

      <details className="diag">
        <summary>{t.diagnostics}</summary>
        <p className="fine" dir="ltr">
          model {st.diag.model ?? modelId} · model {Math.round(st.diag.modelMs)} ms · locate {Math.round(st.diag.locateMs)} ms ·
          updates {st.diag.updates} · skipped {st.diag.skipped} · mic {st.diag.inputRate || "–"} Hz · {st.diag.processing || "–"} ·
          level {Math.round(st.level)} dB
          {loc ? ` · state ${loc.kind}${"conf" in loc ? ` ${Math.round(loc.conf * 100)}%` : ""}` : ""}
        </p>
        {st.diag.words && (
          <p className="fine" dir="auto">
            <span dir="ltr">
              words: {st.diag.words.matched}/{st.diag.words.heard}
              {st.diag.words.recent.length ? " · " : ""}
            </span>
            {st.diag.words.recent.join(" ")}
          </p>
        )}
        {st.heard && (
          <p className="fine" dir="auto">
            {st.heard.slice(-160)}
          </p>
        )}
      </details>
      <p className="fine">{t.betaPrivacy}</p>
    </>
  );
}
