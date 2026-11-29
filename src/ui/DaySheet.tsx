import { COPTIC_MONTH_NAMES, isoFromFixed, todayFixed } from "../domain/calendar/coptic";
import { settingsStore } from "../state/settings";
import { useApp } from "./AppContext";
import { Sheet } from "./Sheet";
import { Field, Toggle } from "./controls";

export function copticDateLabel(c: { day: number; month: number; year: number }, lang: "en" | "ar") {
  const m = COPTIC_MONTH_NAMES[c.month]![lang];
  return lang === "ar" ? `${c.day} ${m} ${c.year} ش` : `${c.day} ${m} ${c.year} AM`;
}

export function DaySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings: s, t, day, L } = useApp();
  const set = settingsStore.update.bind(settingsStore);
  const iso = isoFromFixed(day.date);
  const isToday = day.date === todayFixed();
  const tune = day.tags.has("adam-days")
    ? { en: "Adam day (Sun–Tue)", ar: "يوم آدام (الأحد – الثلاثاء)" }
    : { en: "Watos day (Wed–Sat)", ar: "يوم واطس (الأربعاء – السبت)" };
  const facts = [...day.labels, tune];
  if (day.tags.has("fast-weekday")) facts.push({ en: "Fasting day", ar: "يوم صوم" });

  return (
    <Sheet open={open} title={t.day} onClose={onClose}>
      <div className="day-hero">
        <div className="day-week">{t.weekdays[day.weekday]}</div>
        <div className="day-coptic">{copticDateLabel(day.coptic, s.uiLang)}</div>
        <ul className="day-facts">
          {facts.map((f, i) => (
            <li key={i}>{L(f)}</li>
          ))}
        </ul>
      </div>
      <p className="hint">{t.dayIntro}</p>
      <Field label={t.date} htmlFor="date">
        <div className="date-row">
          <input
            id="date"
            type="date"
            value={iso}
            onChange={(e) => e.target.value && set({ dateOverride: e.target.value })}
          />
          <button className="btn" disabled={isToday && !s.dateOverride} onClick={() => set({ dateOverride: null })}>
            {t.useToday}
          </button>
        </div>
      </Field>
      <Toggle id="bishop" label={t.bishopPresent} checked={s.bishop} onChange={(v) => set({ bishop: v })} />
      <Toggle id="monastery" label={t.inMonastery} checked={s.monastery} onChange={(v) => set({ monastery: v })} />
    </Sheet>
  );
}
