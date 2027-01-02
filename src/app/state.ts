// The one state the UI renders from. In live mode the user's actions change it, and
// each change worth recording is a telemetry event. In replay mode a recorded
// session's events rebuild it (src/replay/fold.ts). So what the UI shows of a screen
// is what its telemetry state holds: the screen and its fields from
// configs/telemetry/events.json. The data a screen lists is not here: it comes from
// the data layer (src/data/data.ts).

import type { PlayerCommand, PlayerIssue } from "../core/config";
import type { ArtifactStep, MediaKind, MediaReference } from "../data/shapes";
import { findStep, type StepPlace, type StepsChange } from "../data/steps";
import type { ScreenState } from "../telemetry/check";

export type { ScreenState };

/** Overlays that are not screens of their own in telemetry, so replay does not show them. */
export type Overlay = "user_menu" | "licenses" | "delete" | "log_entry" | "draw_step" | null;

export interface Toast {
  id: number;
  message: string;
  kind: "error" | "notice";
}

/** What the delete dialog asks about. kind is also the data the thing is listed in, but for the user themselves. */
export interface DeleteTarget {
  kind: "artifacts" | "session_log" | "user";
  id: string;
  title: string;
}

/** A box that asks AI for something, to create or remake an artifact, and the request it sent. */
export interface AiRequest {
  prompt: string;
  /** The service's task, once it started one. */
  taskId: string | null;
  /** gave_up: the website stopped waiting, and the task goes on. */
  status: "draft" | "starting" | "waiting" | "gave_up" | "failed";
  /** For the user, when failed. */
  error: string | null;
}

export const EMPTY_REQUEST: AiRequest = { prompt: "", taskId: null, status: "draft", error: null };

/** Whether the request is on its way, so its box waits. */
export const isBusy = ({ status }: AiRequest): boolean => status === "starting" || status === "waiting";

/** In place of an artifact's id: the one being written by hand, which has none yet. */
export const MANUAL_ID = "manual";

/** A step AI draws now. */
export interface StepDrawing {
  /** Made here, to know it again as its other fields change. */
  id: number;
  artifactId: string;
  /** The hidden artifact AI draws it in, for one written by hand: the service draws only saved steps. */
  copy: { id: string | number; place: StepPlace } | null;
  /** The step when the user asked. It can move meanwhile. */
  place: StepPlace;
  kind: MediaKind;
}

/** What AI draws now of these steps, by their index. */
export function drawnIn(drawings: readonly StepDrawing[], id: string, steps: ArtifactStep[]): Map<number, MediaKind> {
  const drawn = new Map<number, MediaKind>();
  for (const { artifactId, place, kind } of drawings) {
    const at = artifactId === id ? findStep(steps, place) : null;
    if (at !== null) drawn.set(at, kind);
  }
  return drawn;
}

/** The window where the user picks the image a drawing takes its style from, before AI starts. */
export interface DrawingDraft extends StepDrawing {
  /** Best first. Null until the service gave them. */
  references: MediaReference[] | null;
  picked: MediaReference | null;
  /** For the user, when they could not be read. */
  error: string | null;
}

/** The artifact being written by hand. */
export interface ManualDraft extends StepsChange {
  title: string;
  /** Whether the steps are questions with answers. Answers written before it was turned off are kept, but not sent. */
  quiz: boolean;
  saving: boolean;
  /** For the user, when it was not created. */
  error: string | null;
}

export const EMPTY_MANUAL: ManualDraft = {
  title: "",
  quiz: false,
  steps: [],
  step_kind: "unmeasured",
  saving: false,
  error: null,
};

/** The forms that send a text to the people behind the service, each by its screen's name. */
export type FeedbackKind = "feature_request" | "contact_message";

export interface FeedbackDraft {
  message: string;
  /** Of a contact message only, both optional. */
  name: string;
  email: string;
  status: "draft" | "sending" | "sent";
  /** For the user, when it was not sent. */
  error: string | null;
}

export const EMPTY_FEEDBACK: FeedbackDraft = { message: "", name: "", email: "", status: "draft", error: null };

export const isFeedback = (screen: string): screen is FeedbackKind =>
  screen === "feature_request" || screen === "contact_message";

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
  create: AiRequest;
  /** The remake box of each artifact, by its id. One that is not here is empty. */
  remakes: ReadonlyMap<string, AiRequest>;
  /** One that failed, or took too long, is no longer here: a toast tells it. */
  drawings: readonly StepDrawing[];
  /** Kept after its window closes, so it keeps its content while it animates out. */
  drawingDraft: DrawingDraft | null;
  manual: ManualDraft;
  feedback: Record<FeedbackKind, FeedbackDraft>;
  /**
   * In replay, whether AI could read each artifact at this moment, by its id, where the
   * events tell. Empty in the live app, where the artifact itself says it.
   */
  aiAccess: ReadonlyMap<string, boolean>;
  /** The user is being deleted. */
  deletingUser: boolean;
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
  | { type: "create"; create: AiRequest }
  /** Null empties the box. */
  | { type: "remake"; artifactId: string; remake: AiRequest | null }
  | { type: "drawings"; drawings: readonly StepDrawing[] }
  | { type: "drawing_draft"; drawingDraft: DrawingDraft | null }
  | { type: "manual"; manual: ManualDraft }
  | { type: "feedback"; kind: FeedbackKind; feedback: FeedbackDraft }
  | { type: "ai_access"; aiAccess: ReadonlyMap<string, boolean> }
  | { type: "deleting_user"; deleting: boolean }
  /** Empties every box and form, so the next user finds nothing of this one's. */
  | { type: "forget_drafts" }
  | { type: "log_entry"; logEntry: LogEntryDraft }
  | { type: "player"; player: PlayerView }
  | { type: "toast"; toast: Toast | null };

/** The first screen: the login gate. */
export const START_SCREEN: ScreenState = { screen: "login" };

/** Screens shown over another, header included, that return where they came from. */
export const FULL_SCREENS: readonly string[] = ["settings", "feature_request", "contact_message"];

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

const EMPTY_DRAFTS = {
  create: EMPTY_REQUEST,
  remakes: new Map<string, AiRequest>(),
  drawings: [] as readonly StepDrawing[],
  drawingDraft: null,
  manual: EMPTY_MANUAL,
  feedback: { feature_request: EMPTY_FEEDBACK, contact_message: EMPTY_FEEDBACK },
  logEntry: EMPTY_LOG_ENTRY,
};

export function initialState(themeId: string): AppState {
  return {
    ...EMPTY_DRAFTS,
    screen: START_SCREEN,
    previousScreen: null,
    overlay: null,
    deleteTarget: null,
    themeId,
    voiceId: null,
    userId: null,
    userName: null,
    aiAccess: new Map(),
    deletingUser: false,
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
    case "remake": {
      const remakes = new Map(state.remakes);
      if (action.remake) remakes.set(action.artifactId, action.remake);
      else remakes.delete(action.artifactId);
      return { ...state, remakes };
    }
    case "drawings":
      return { ...state, drawings: action.drawings };
    case "drawing_draft":
      return { ...state, drawingDraft: action.drawingDraft };
    case "manual":
      return { ...state, manual: action.manual };
    case "feedback":
      return { ...state, feedback: { ...state.feedback, [action.kind]: action.feedback } };
    case "ai_access":
      return { ...state, aiAccess: action.aiAccess };
    case "deleting_user":
      return { ...state, deletingUser: action.deleting };
    case "forget_drafts":
      return { ...state, ...EMPTY_DRAFTS };
    case "log_entry":
      return { ...state, logEntry: action.logEntry };
    case "player":
      return { ...state, player: action.player };
    case "toast":
      return { ...state, toast: action.toast };
  }
}
