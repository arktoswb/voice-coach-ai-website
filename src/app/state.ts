// The one state the UI renders from. In live mode the user's actions change it, and
// each change worth recording is a telemetry event. In replay mode a recorded
// session's events rebuild it (src/replay/fold.ts). So what the UI shows of a screen
// is what its telemetry state holds: the screen and its fields from
// configs/telemetry/events.json. The data a screen lists is not here: it comes from
// the data layer (src/data/data.ts).

import type { PlayerCommand, PlayerIssue } from "../core/config";
import type { ScreenState } from "../telemetry/check";

export type { ScreenState };

/** Overlays that are not screens of their own in telemetry, so replay does not show them. */
export type Overlay = "user_menu" | "licenses" | "delete" | "log_entry" | null;

export interface Toast {
  id: number;
  message: string;
  kind: "error" | "notice";
}

/** What the delete dialog asks about. kind is also the data the thing is listed in. */
export interface DeleteTarget {
  kind: "artifacts" | "session_log";
  id: string;
  title: string;
}

/** The create box and the request it sent. */
export interface CreateRequest {
  prompt: string;
  /** The service's task, once it started one. */
  taskId: string | null;
  /** gave_up: the website stopped waiting, and the task goes on. */
  status: "draft" | "starting" | "waiting" | "gave_up" | "failed";
  /** For the user, when failed. */
  error: string | null;
}

export const EMPTY_CREATE: CreateRequest = { prompt: "", taskId: null, status: "draft", error: null };

/** The Session Log entry being written. */
export interface LogEntryDraft {
  /** Null for a new entry. */
  id: string | null;
  text: string;
  /** The text there is no need to keep: as it was opened, saved or given up. */
  settled: string;
  saving: boolean;
  /** For the user, when it was not saved. */
  error: string | null;
}

export const EMPTY_LOG_ENTRY: LogEntryDraft = { id: null, text: "", settled: "", saving: false, error: null };

/** What the player shows next to its screen's fields. */
export interface PlayerView {
  /** asking: the browser asks the user for it. speaking: closed, since the coach speaks. */
  microphone: "off" | "asking" | "speaking" | "starting" | "listening";
  /** What was just heard, and the command taken from it. */
  heard: { text: string; command: PlayerCommand | null } | null;
  /** What does not work now, the oldest first. */
  issues: PlayerIssue[];
}

export const EMPTY_PLAYER: PlayerView = { microphone: "off", heard: null, issues: [] };

export interface AppState {
  screen: ScreenState;
  /** Where a screen over another, such as settings, returns to when closed. */
  previousScreen: ScreenState | null;
  overlay: Overlay;
  /** Kept after the dialog closes, so it keeps its words while it animates out. */
  deleteTarget: DeleteTarget | null;
  themeId: string;
  /** The coach voice in the user's settings. Null when not known, as before login. */
  voiceId: string | null;
  userId: string | null;
  /** Null before login, and in replay, whose events name no one. */
  userName: string | null;
  create: CreateRequest;
  logEntry: LogEntryDraft;
  player: PlayerView;
  toast: Toast | null;
}

export type AppAction =
  /** previous is the screen under a full screen, when it is not the one shown now. */
  | { type: "navigate"; screen: ScreenState; previous?: ScreenState | null }
  | { type: "back" }
  /** The same screens with other fields, as when a list is read. */
  | { type: "fields"; screen: ScreenState; previousScreen: ScreenState | null }
  | { type: "overlay"; overlay: Overlay }
  | { type: "ask_delete"; target: DeleteTarget }
  | { type: "theme"; themeId: string }
  | { type: "voice"; voiceId: string | null }
  | { type: "user"; userId: string | null; userName?: string }
  | { type: "create"; create: CreateRequest }
  | { type: "log_entry"; logEntry: LogEntryDraft }
  | { type: "player"; player: PlayerView }
  | { type: "toast"; toast: Toast | null };

/** The first screen: the login gate. */
export const START_SCREEN: ScreenState = { screen: "login" };

/** Screens shown over another, header included, that return where they came from. */
export const FULL_SCREENS: readonly string[] = ["settings"];

export const isFullScreen = (screen: ScreenState): boolean => FULL_SCREENS.includes(screen.screen);

/** The screen drawn under the header: the one under a full screen, else the screen itself. */
export function baseScreen(state: AppState): ScreenState {
  return isFullScreen(state.screen) ? (state.previousScreen ?? START_SCREEN) : state.screen;
}

/** Whether two screens are the same with the same fields. */
export function sameScreen(a: ScreenState | null, b: ScreenState | null): boolean {
  if (!a || !b) return a === b;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => a[key] === b[key]);
}

export function initialState(themeId: string): AppState {
  return {
    screen: START_SCREEN,
    previousScreen: null,
    overlay: null,
    deleteTarget: null,
    themeId,
    voiceId: null,
    userId: null,
    userName: null,
    create: EMPTY_CREATE,
    logEntry: EMPTY_LOG_ENTRY,
    player: EMPTY_PLAYER,
    toast: null,
  };
}

export function reduce(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case "navigate": {
      const under = isFullScreen(state.screen) ? state.previousScreen : state.screen;
      // Into a full screen: remember where from. Within full screens: keep it. Out: forget it.
      const previousScreen = isFullScreen(action.screen) ? (action.previous ?? under) : null;
      return { ...state, screen: action.screen, previousScreen, overlay: null };
    }
    case "back":
      return { ...state, screen: state.previousScreen ?? START_SCREEN, previousScreen: null };
    case "fields":
      return { ...state, screen: action.screen, previousScreen: action.previousScreen };
    case "overlay":
      return { ...state, overlay: action.overlay };
    case "ask_delete":
      return { ...state, overlay: "delete", deleteTarget: action.target };
    case "theme": {
      // The settings screen records the theme it shows, so its next event carries the new one.
      const screen = "theme" in state.screen ? { ...state.screen, theme: action.themeId } : state.screen;
      return { ...state, themeId: action.themeId, screen };
    }
    case "voice": {
      const shown = state.screen.screen === "settings" && action.voiceId !== null;
      const screen = shown ? { ...state.screen, voice_id: action.voiceId! } : state.screen;
      return { ...state, voiceId: action.voiceId, screen };
    }
    case "user":
      return { ...state, userId: action.userId, userName: action.userName ?? null };
    case "create":
      return { ...state, create: action.create };
    case "log_entry":
      return { ...state, logEntry: action.logEntry };
    case "player":
      return { ...state, player: action.player };
    case "toast":
      return { ...state, toast: action.toast };
  }
}
