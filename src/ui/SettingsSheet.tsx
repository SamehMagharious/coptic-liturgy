import { settingsStore } from "../state/settings";
import { isWakeLockSupported } from "../platform/wakeLock";
import { useApp } from "./AppContext";
import { Sheet } from "./Sheet";
import { Field, Segmented, Toggle } from "./controls";

export function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { settings: s, t } = useApp();
  const set = settingsStore.update.bind(settingsStore);
  return (
    <Sheet open={open} title={t.settings} onClose={onClose}>
      <Field label={t.columns}>
        <Toggle id="col-ar" label={t.arabic} checked={s.showArabic} onChange={(v) => set({ showArabic: v })} />
        <Toggle id="col-cop" label={t.copAr} checked={s.showCopAr} onChange={(v) => set({ showCopAr: v })} />
        <Toggle id="col-en" label={t.english} checked={s.showEnglish} onChange={(v) => set({ showEnglish: v })} />
        <Toggle id="cop-first" label={t.copArFirst} checked={s.copArFirst} onChange={(v) => set({ copArFirst: v })} />
      </Field>
      <Field label={t.layout} htmlFor="layout">
        <Segmented
          id="layout"
          value={s.layout}
          onChange={(v) => set({ layout: v })}
          options={[
            { value: "side", label: t.sideBySide },
            { value: "stack", label: t.stacked },
          ]}
        />
      </Field>
      <Field label={`${t.textSize} · ${Math.round(s.fontScale * 100)}%`} htmlFor="size">
        <div className="size-row">
          <span className="a-small" aria-hidden>
            ع
          </span>
          <input
            id="size"
            type="range"
            min={0.8}
            max={1.8}
            step={0.05}
            value={s.fontScale}
            onChange={(e) => set({ fontScale: Number(e.target.value) })}
          />
          <span className="a-big" aria-hidden>
            ع
          </span>
        </div>
      </Field>
      <Field label={t.conditional} htmlFor="cond">
        <Segmented
          id="cond"
          value={s.conditionalMode}
          onChange={(v) => set({ conditionalMode: v })}
          options={[
            { value: "today", label: t.condToday },
            { value: "all", label: t.condAll },
          ]}
        />
      </Field>
      <Field label={t.rubrics} htmlFor="rubrics">
        <Segmented
          id="rubrics"
          value={s.rubrics}
          onChange={(v) => set({ rubrics: v })}
          options={[
            { value: "collapsed", label: t.rubricsCollapsed },
            { value: "shown", label: t.rubricsShown },
            { value: "hidden", label: t.rubricsHidden },
          ]}
        />
      </Field>
      <Toggle
        id="focus"
        label={t.focusPeople}
        hint={t.focusPeopleHint}
        checked={s.focusPeople}
        onChange={(v) => set({ focusPeople: v })}
      />
      {isWakeLockSupported() && (
        <Toggle id="awake" label={t.keepAwake} checked={s.keepAwake} onChange={(v) => set({ keepAwake: v })} />
      )}
      <Field label={t.theme} htmlFor="theme">
        <Segmented
          id="theme"
          value={s.theme}
          onChange={(v) => set({ theme: v })}
          options={[
            { value: "system", label: t.system },
            { value: "light", label: t.light },
            { value: "dark", label: t.dark },
          ]}
        />
      </Field>
      <Field label={t.language} htmlFor="lang">
        <Segmented
          id="lang"
          value={s.uiLang}
          onChange={(v) => set({ uiLang: v })}
          options={[
            { value: "en", label: "English" },
            { value: "ar", label: "عربي" },
          ]}
        />
      </Field>
      <button className="btn ghost" onClick={() => settingsStore.reset()}>
        {t.reset}
      </button>
    </Sheet>
  );
}
