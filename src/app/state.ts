// The one state the UI renders from. In live mode the user's actions change it, and
// each change worth recording is a telemetry event. In replay mode a recorded
// session's events rebuild it (src/replay/fold.ts). So what the UI shows of a screen
// is what its telemetry state holds: the screen and its fields from
// configs/telemetry/events.json.

import type { ScreenState } from "../telemetry/check";

export type { ScreenState };

/** Overlays that are not screens of their own in telemetry, so replay does not show them. */
export type Overlay = "user_menu" | "licenses" | null;

export interface Toast {
  id: number;
  message: string;
  kind: "error" | "notice";
}

export interface AppState {
  screen: ScreenState;
  /** Where a screen over another, such as settings, returns to when closed. */
  previousScreen: ScreenState | null;
  overlay: Overlay;
  themeId: string;
  userId: string | null;
  toast: Toast | null;
}

export type AppAction =
  | { type: "navigate"; screen: ScreenState }
  | { type: "back" }
  | { type: "overlay"; overlay: Overlay }
  | { type: "theme"; themeId: string }
  | { type: "user"; userId: string | null }
  | { type: "toast"; toast: Toast | null };

/** The first screen: the login gate. */
export const START_SCREEN: ScreenState = { screen: "login" };

/** Screens shown over another, header included, that return where they came from. */
export const FULL_SCREENS: readonly string[] = ["settings"];

export function initialState(themeId: string): AppState {
  return { screen: START_SCREEN, previousScreen: null, overlay: null, themeId, userId: null, toast: null };
}

export function reduce(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case "navigate": {
      const toFull = FULL_SCREENS.includes(action.screen.screen);
      const fromFull = FULL_SCREENS.includes(state.screen.screen);
      // Into a full screen: remember where from. Within full screens: keep it. Out: forget it.
      const previousScreen = toFull ? (fromFull ? state.previousScreen : state.screen) : null;
      return { ...state, screen: action.screen, previousScreen, overlay: null };
    }
    case "back":
      return { ...state, screen: state.previousScreen ?? START_SCREEN, previousScreen: null };
    case "overlay":
      return { ...state, overlay: action.overlay };
    case "theme": {
      // The settings screen records the theme it shows, so its next event carries the new one.
      const screen = "theme" in state.screen ? { ...state.screen, theme: action.themeId } : state.screen;
      return { ...state, themeId: action.themeId, screen };
    }
    case "user":
      return { ...state, userId: action.userId };
    case "toast":
      return { ...state, toast: action.toast };
  }
}
