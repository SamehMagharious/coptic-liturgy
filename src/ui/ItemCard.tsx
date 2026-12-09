import { memo, useState } from "react";
import type { Tone } from "../domain/audio/schema";
import type { PlacedItem } from "../domain/navigation";
import { useApp } from "./AppContext";
import { ConditionBadge } from "./ConditionBadge";
import { RubricView, TextBlockView } from "./Blocks";
import { useLibrary, usePlayerState } from "./playback";
import { player } from "../platform/audio";

interface Props {
  placed: PlacedItem;
  current: boolean;
  onSelect: (id: string) => void;
}

function ItemCardImpl({ placed, current, onSelect }: Props) {
  const { item, active } = placed;
  const { settings: s, t, L, reveal } = useApp();
  const [peek, setPeek] = useState(false);
  const revealed = reveal?.itemId === item.id;
  const sub = s.uiLang === "en" ? item.title.ar : item.title.en;
  const lib = useLibrary();
  const playingHere = lib.playingItemId === item.id;
  const hiddenToday = !active && s.conditionalMode === "today" && !peek && !revealed && !playingHere;

  return (
    <article
      id={`item-${item.id}`}
      className={`item kind-${item.kind}${active ? "" : " inactive"}${current ? " current" : ""}${hiddenToday ? " closed" : ""}`}
      aria-current={current ? "step" : undefined}
    >
      <header className="item-head">
        <button className="item-title" onClick={() => onSelect(item.id)}>
          <span className="t-main">{L(item.title)}</span>
          {sub && <span className="t-sub" dir="auto">{sub}</span>}
        </button>
        <div className="badges">
          {item.when && <ConditionBadge cond={item.when} active={active} />}
          {item.optional && <span className="badge opt">{t.optional}</span>}
          {lib.has(item.id) && <PlayButton itemOpen={playingHere} tone={lib.toneOf(item.id)} onOpen={() => lib.open(item)} />}
          {!active && s.conditionalMode === "today" && !revealed && !playingHere && (
            <button className="link" onClick={() => setPeek(!peek)} aria-expanded={peek}>
              {peek ? t.hide : t.showAnyway}
            </button>
          )}
        </div>
      </header>

      {!hiddenToday && (
        <>
          {item.notes?.map((n, i) => (
            <p key={i} className="note" dir="auto">
              {L(n)}
            </p>
          ))}
          <div className="blocks">
            {item.blocks.map((b) =>
              b.type === "text" ? <TextBlockView key={b.id} block={b} /> : <RubricView key={b.id} block={b} />,
            )}
          </div>
        </>
      )}
    </article>
  );
}

function PlayButton({ itemOpen, tone, onOpen }: { itemOpen: boolean; tone: Tone | null; onOpen: () => void }) {
  const { t } = useApp();
  // Items with several tunes say which one will play (the selected day's, by default).
  const label = tone ? `${t.play} · ${t.tones[tone]}` : t.play;
  return itemOpen ? <OpenPlayButton /> : (
    <button className="play-chip" onClick={onOpen} aria-label={tone ? `${t.play}: ${t.toneLabel(tone)}` : t.play}>
      <svg viewBox="0 0 24 24" aria-hidden>
        <path d="M8 5.5v13l11-6.5z" />
      </svg>
      {label}
    </button>
  );
}

/** Only the open item's button follows the player state (so other cards don't re-render). */
function OpenPlayButton() {
  const { t } = useApp();
  const st = usePlayerState();
  return (
    <button className="play-chip on" onClick={() => player.toggle()} aria-label={st.playing ? t.pause : t.play}>
      <svg viewBox="0 0 24 24" aria-hidden>
        <path d={st.playing ? "M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" : "M8 5.5v13l11-6.5z"} />
      </svg>
      {st.playing ? t.playing : t.play}
    </button>
  );
}

export const ItemCard = memo(ItemCardImpl);
