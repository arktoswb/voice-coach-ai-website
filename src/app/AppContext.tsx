// What every component reads: the state, the actions that change it, and the services
// of the mode the app runs in. Components never branch on the mode to change state:
// in replay the actions do nothing and the services reach nothing. They read the mode
// only to skip side effects that belong to a live user, such as loading data, moving
// focus or playing audio.

import { createContext, useContext } from "react";
import type { Api } from "../core/api";
import type { Telemetry } from "../telemetry/telemetry";
import type { AppState, Overlay, ScreenState } from "./state";

export type AppMode = "live" | "replay";

export interface AppActions {
  navigate(screen: ScreenState): void;
  /** Closes a full-screen screen, back to where it was opened. */
  back(): void;
  openOverlay(overlay: Exclude<Overlay, null>): void;
  closeOverlay(): void;
  setTheme(themeId: string): void;
  showToast(message: string, kind?: "error" | "notice"): void;
  dismissToast(): void;
  /** Shows an error and records it as client_error. */
  reportError(code: string, message: string): void;
}

export interface AppContextValue {
  mode: AppMode;
  state: AppState;
  actions: AppActions;
  api: Api;
  telemetry: Telemetry;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp outside AppContext");
  return value;
}

/** The actions of replay mode: the recorded session drives the state, never the viewer. */
export const replayActions: AppActions = {
  navigate: () => undefined,
  back: () => undefined,
  openOverlay: () => undefined,
  closeOverlay: () => undefined,
  setTheme: () => undefined,
  showToast: () => undefined,
  dismissToast: () => undefined,
  reportError: () => undefined,
};
