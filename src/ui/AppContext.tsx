import { createContext, useContext } from "react";
import type { Settings } from "../state/settings";
import type { Strings } from "../i18n/strings";
import type { LiturgicalContext } from "../domain/calendar/context";

export interface AppCtx {
  settings: Settings;
  t: Strings;
  day: LiturgicalContext;
  /** Pick the UI-language variant of a localized text. */
  L: (text: { ar: string; en?: string }) => string;
  /** Item/block opened from a search result: shown even if not said today, and flashed. */
  reveal: Reveal | null;
}

export interface Reveal {
  itemId: string;
  blockId: string | null;
}

export const AppContext = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const c = useContext(AppContext);
  if (!c) throw new Error("AppContext missing");
  return c;
}
