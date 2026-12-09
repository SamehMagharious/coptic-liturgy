import { useMemo, useState } from "react";
import type { RubricBlock, TextBlock } from "../domain/content/schema";
import { evaluate } from "../domain/conditions";
import { useApp } from "./AppContext";
import { ConditionBadge } from "./ConditionBadge";
import { splitLines } from "../domain/audio/lines";
import { useNow } from "./playback";
import { lineKey, type CueLang } from "../domain/audio/cues";

const LONG = 140; // characters before a priest/deacon prayer is folded in focus mode

export function TextBlockView({ block }: { block: TextBlock }) {
  const { settings: s, t, day, reveal } = useApp();
  const now = useNow();
  const [open, setOpen] = useState(false);
  const inPlayback = !!now.session && now.session.item.blocks.some((b) => b.id === block.id);
  const singing = inPlayback && now.cue?.block === block.id;
  const hasArabicCues = inPlayback && !!now.session?.cues.some((c) => c.block === block.id && c.lang === "ar");
  const active = evaluate(block.when, day.tags);
  const revealed = reveal?.blockId === block.id;
  if (!active && s.conditionalMode === "today" && !revealed) return null;

  const foldable = !inPlayback && s.focusPeople && block.role !== "people" && block.ar.length > LONG;
  const folded = foldable && !open && !revealed;

  const cols: { key: string; text: string; cls: string; dir: "rtl" | "ltr"; label: string }[] = [];
  const ar = { key: "ar", text: block.ar, cls: "col ar", dir: "rtl" as const, label: t.arabic };
  const cop = { key: "cop", text: block.copAr, cls: "col cop", dir: "rtl" as const, label: t.copAr };
  if (s.copArFirst) {
    if (s.showCopAr) cols.push(cop);
    if (s.showArabic) cols.push(ar);
  } else {
    if (s.showArabic) cols.push(ar);
    if (s.showCopAr) cols.push(cop);
  }
  if (s.showEnglish && block.en) cols.push({ key: "en", text: block.en, cls: "col en", dir: "ltr", label: t.english });
  if (cols.length === 0) cols.push(ar);

  const layout = s.layout === "side" && cols.length > 1 ? `side n${cols.length}` : "stack";

  return (
    <div
      id={`blk-${block.id}`}
      className={`blk role-${block.role}${active ? "" : " inactive"}${folded ? " folded" : ""}${revealed ? " flash" : ""}${singing ? " singing" : ""}`}
    >
      <div className="blk-head">
        <span className="role">{t[block.role]}</span>
        {block.when && <ConditionBadge cond={block.when} active={active} />}
      </div>
      <div className={`cols ${layout}`} dir="rtl">
        {cols.map((c) =>
          (c.key === "cop" || (c.key === "ar" && hasArabicCues)) && inPlayback ? (
            <Lines
              key={c.key}
              block={block}
              lang={c.key as CueLang}
              label={c.label}
              current={singing && (now.cue!.lang ?? "cop") === c.key ? now.cue!.line : -1}
              onLine={(line) => now.seekLine({ block: block.id, line, lang: c.key as CueLang })}
            />
          ) : (
            <p key={c.key} className={c.cls} dir={c.dir} lang={c.key === "en" ? "en" : "ar"} aria-label={c.label}>
              {c.text}
            </p>
          ),
        )}
      </div>
      {foldable && (
        <button className="link fold" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? t.less : t.more}
        </button>
      )}
    </div>
  );
}

/** A column during playback: one tappable span per line, the current one lit. */
function Lines({ block, lang, label, current, onLine }: { block: TextBlock; lang: CueLang; label: string; current: number; onLine: (line: number) => void }) {
  const text = lang === "ar" ? block.ar : block.copAr;
  const lines = useMemo(() => splitLines(text), [text]);
  return (
    <p className={`col ${lang} lines`} dir="rtl" lang="ar" aria-label={label}>
      {lines.map((text, i) => (
        <span
          key={i}
          data-line={lineKey({ block: block.id, line: i, lang })}
          className={`ln${i === current ? " on" : ""}${current >= 0 && i < current ? " sung" : ""}`}
          aria-current={i === current ? "true" : undefined}
          onClick={() => onLine(i)}
        >
          {text}
        </span>
      ))}
    </p>
  );
}

export function RubricView({ block }: { block: RubricBlock }) {
  const { settings: s, t, day } = useApp();
  const [open, setOpen] = useState(false);
  if (s.rubrics === "hidden") return null;
  const active = evaluate(block.when, day.tags);
  if (!active && s.conditionalMode === "today") return null;
  const collapsible = s.rubrics === "collapsed" && block.ar.length > 70;
  const shut = collapsible && !open;
  const text = s.uiLang === "en" && block.en ? block.en : block.ar;
  const isAr = !(s.uiLang === "en" && block.en);
  return (
    <div className={`rubric${block.inaudible ? " inaudible" : ""}${shut ? " shut" : ""}`}>
      {block.inaudible && <span className="tag">{t.inaudible}</span>}
      <p dir={isAr ? "rtl" : "ltr"} lang={isAr ? "ar" : "en"} onClick={collapsible ? () => setOpen(!open) : undefined}>
        {text}
      </p>
      {collapsible && (
        <button className="link" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? t.less : t.more}
        </button>
      )}
    </div>
  );
}
