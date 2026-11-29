import type { Condition } from "../domain/content/schema";
import { useApp } from "./AppContext";

export function ConditionBadge({ cond, active }: { cond: Condition; active: boolean }) {
  const { L, t } = useApp();
  return (
    <span className={`badge ${active ? "on" : "off"}`} title={active ? t.today : t.notToday}>
      <span className="dot" aria-hidden />
      {L(cond.label)}
      {!active && <span className="sr"> · {t.notToday}</span>}
    </span>
  );
}
