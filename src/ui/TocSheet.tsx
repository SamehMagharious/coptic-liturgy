import type { PlacedItem } from "../domain/navigation";
import { useApp } from "./AppContext";
import { Sheet } from "./Sheet";

interface Props {
  open: boolean;
  onClose: () => void;
  placed: PlacedItem[];
  currentId: string | null;
  onJump: (id: string) => void;
}

export function TocSheet({ open, onClose, placed, currentId, onJump }: Props) {
  const { t, L } = useApp();
  const groups: { id: string; title: string; rows: PlacedItem[] }[] = [];
  for (const p of placed) {
    const last = groups[groups.length - 1];
    if (last && last.id === p.section.id) last.rows.push(p);
    else groups.push({ id: p.section.id, title: L(p.section.title), rows: [p] });
  }
  return (
    <Sheet open={open} title={t.contents} onClose={onClose} side="start">
      <nav className="toc">
        {groups.map((g) => (
          <section key={g.id}>
            <h3>{g.title}</h3>
            <ol>
              {g.rows.map(({ item, active }) => (
                <li key={item.id}>
                  <button
                    className={`toc-row${active ? "" : " off"}${item.id === currentId ? " cur" : ""}`}
                    onClick={() => onJump(item.id)}
                  >
                    <span>{L(item.title)}</span>
                    {item.when && <span className={`mini ${active ? "on" : "off"}`}>{active ? t.today : t.notToday}</span>}
                  </button>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </nav>
    </Sheet>
  );
}
