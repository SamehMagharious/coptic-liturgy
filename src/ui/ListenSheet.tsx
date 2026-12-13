import { useState } from "react";
import type { PlacedItem } from "../domain/navigation";
import { reasonText } from "../platform/speech";
import { settingsStore } from "../state/settings";
import { useApp } from "./AppContext";
import { Segmented, Toggle } from "./controls";
import { Sheet } from "./Sheet";
import type { useListen } from "./useListen";
import { BetaPanel } from "./BetaPanel";
import type { useListenBeta } from "./useListenBeta";

interface Props {
  open: boolean;
  onClose: () => void;
  listen: ReturnType<typeof useListen>;
  beta: ReturnType<typeof useListenBeta>;
  placed: PlacedItem[];
  currentId: string | null;
  onGo: (itemId: string) => void;
}

export function ListenSheet({ open, onClose, listen, beta, placed, currentId, onGo }: Props) {
  const { settings: s, t, L } = useApp();
  const betaOn = beta.state.supported && s.listenEngine === "beta";
  const [anywhere, setAnywhere] = useState(!currentId);
  const st = listen.state;
  const title = (id: string) => {
    const p = placed.find((x) => x.item.id === id);
    return p ? L(p.item.title) : id;
  };
  const active = st.phase === "starting" || st.phase === "listening";
  const following = active && st.mode === "follow";
  const err = reasonText(st.error ?? undefined, s.uiLang === "en");
  const mm = `${Math.floor(st.seconds / 60)}:${String(st.seconds % 60).padStart(2, "0")}`;

  return (
    <Sheet open={open} title={t.listen} onClose={onClose}>
      {beta.state.supported && (
        <div className="field">
          <span className="field-label">{t.engine}</span>
          <Segmented
            id="listen-engine"
            value={s.listenEngine}
            onChange={(v) => {
              void listen.stop();
              beta.stop();
              settingsStore.update({ listenEngine: v });
            }}
            options={[
              { value: "standard", label: t.engineStandard },
              { value: "beta", label: t.engineBeta },
            ]}
          />
        </div>
      )}
      {betaOn ? (
        <BetaPanel beta={beta} placed={placed} currentId={currentId} onGo={onGo} />
      ) : st.available === false ? (
        <p className="hint">{t.noSpeech}</p>
      ) : (
        <>
          <p className="hint">{t.listenIntro}</p>
          <div className="field">
            <span className="field-label">{t.massLang}</span>
            <Segmented
              id="mass-lang"
              value={s.massLang}
              onChange={(v) => settingsStore.update({ massLang: v })}
              options={[
                { value: "ar", label: t.massArabic },
                { value: "en", label: t.massEnglish },
              ]}
            />
            <p className="fine">{t.copticNote}</p>
          </div>
          {!active && <Toggle id="anywhere" label={t.notSure} checked={anywhere} onChange={setAnywhere} />}

          <div className="mic-row">
            <button
              className={`mic${active ? " on" : ""}`}
              aria-label={active ? t.stopListening : t.startListening}
              onClick={() => (active ? void listen.stop() : listen.start("find", s.massLang, anywhere))}
              disabled={st.available === null}
            >
              <svg viewBox="0 0 24 24" aria-hidden>
                {active ? <rect x="7" y="7" width="10" height="10" rx="2" /> : <path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3" />}
              </svg>
            </button>
            <div className="mic-label">
              <strong>{active ? (following ? t.following : t.listening) : t.startListening}</strong>
              {active && <span className="mic-time">{mm}</span>}
            </div>
          </div>

          {err && <p className="error-note">{err}</p>}

          {(active || st.heard) && (
            <div className="heard">
              <span className="field-label">{t.heard}</span>
              <p dir="auto">{st.heard || t.nothingYet}</p>
            </div>
          )}

          {st.phase === "found" && st.update && (
            <div className="answer">
              <span className="field-label">{t.youAreAt}</span>
              <p className="answer-title">{title(st.update.best.itemId)}</p>
              <div className="answer-actions">
                <button className="btn" onClick={() => onGo(st.update!.best.itemId)}>
                  {t.goThere}
                </button>
                <button
                  className="btn ghost-inline"
                  onClick={() => {
                    onGo(st.update!.best.itemId);
                    listen.start("follow", s.massLang, false);
                  }}
                >
                  {t.keepFollowing}
                </button>
              </div>
            </div>
          )}

          {st.update && st.phase !== "found" && (
            <div className="cands">
              <span className="field-label">{st.phase === "unsure" ? t.notSureYet : t.maybe}</span>
              {st.update.top.map((c) => (
                <button key={c.itemId} className="cand" onClick={() => onGo(c.itemId)}>
                  <span className="cand-title">{title(c.itemId)}</span>
                  <span className="cand-bar" aria-hidden>
                    <span style={{ width: `${Math.round(c.p * 100)}%` }} />
                  </span>
                  <span className="cand-p">{Math.round(c.p * 100)}%</span>
                </button>
              ))}
            </div>
          )}
          <p className="fine">{t.privacy}</p>
        </>
      )}
    </Sheet>
  );
}
