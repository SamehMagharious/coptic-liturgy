import { memo, useState } from "react";
import type { PlacedItem } from "../domain/navigation";
import { useApp } from "./AppContext";
import { ConditionBadge } from "./ConditionBadge";
import { RubricView, TextBlockView } from "./Blocks";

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
  const hiddenToday = !active && s.conditionalMode === "today" && !peek && !revealed;
  const sub = s.uiLang === "en" ? item.title.ar : item.title.en;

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
          {!active && s.conditionalMode === "today" && !revealed && (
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

export const ItemCard = memo(ItemCardImpl);
