// What every component reads: the state, the actions that change it, and the services
// of the mode the app runs in. Components never branch on the mode to change state:
// in replay the actions do nothing and the services reach nothing. They read the mode
// only to skip side effects that belong to a live user, such as moving focus.

import { createContext, useContext } from "react";
import type { Api } from "../core/api";
import type { PlayerCommand } from "../core/config";
import type { DataLayer } from "../data/data";
import type { ExamplePrompt, LogEntry, MediaKind, MediaReference } from "../data/shapes";
import type { StepsChange } from "../data/steps";
import type { PlaylistSettings } from "../player/playlist";
import type { Telemetry } from "../telemetry/telemetry";
import type { AppState, DeleteTarget, FeedbackDraft, FeedbackKind, ManualDraft, Overlay, ScreenState } from "./state";

export type AppMode = "live" | "replay";

/** Those that return a promise resolve when done, and never reject: they report their own errors. */
export interface AppActions {
  navigate(screen: ScreenState): void;
  /** Closes a full-screen screen, back to where it was opened. */
  back(): void;
  openOverlay(overlay: Exclude<Overlay, "delete" | "log_entry" | "draw_step" | null>): void;
  closeOverlay(): void;
  login(userId: string | number): Promise<void>;
  /** Creates a user with this name and logs them in. */
  register(name: string): Promise<void>;
  logout(): void;
  /** Shows a theme at once, and saves it to the user's settings when logged in. */
  setTheme(themeId: string): void;
  setVoice(voiceId: string): void;
  /** Plays a sample of a voice, until it ends or is stopped. */
  previewVoice(voiceId: string): Promise<void>;
  stopPreview(): void;
  /** Opens the create box: with the request it waits for, unsent text, or empty. */
  openCreate(): void;
  /** Opens the create box filled with an example, to change and send. */
  pickExample(example: ExamplePrompt): void;
  editPrompt(prompt: string): void;
  /** Asks AI to create what the create box holds. */
  submitCreate(): void;
  editRemake(artifactId: string, prompt: string): void;
  /** Asks AI to change the artifact as its remake box says. */
  submitRemake(artifactId: string): void;
  /** Changes the artifact being written by hand, which nothing saves before submitManual. */
  editManual(change: Partial<Pick<ManualDraft, "title" | "quiz" | "steps" | "step_kind">>): void;
  /** Creates it, without AI, and opens it. */
  submitManual(): void;
  /** Starts the coach on an artifact. Called in the click itself, or the browser keeps the coach silent. */
  startPlayer(artifactId: string): void;
  playerCommand(command: PlayerCommand): void;
  /** Changes the session at once, and saves the settings to the artifact. */
  changePlaylist(change: Partial<PlaylistSettings>): void;
  /** Shows an artifact's steps changed at once, and saves them a moment later. */
  changeSteps(artifactId: string, change: StepsChange): void;
  /** Opens the window to pick a reference image for an image or video of a step. MANUAL_ID is the artifact being written by hand. */
  openDrawing(artifactId: string, index: number, kind: MediaKind): void;
  /** The same for the step the coach is on, which waits meanwhile. */
  drawCurrentStep(kind: MediaKind): void;
  /** Reads the reference images again, after they could not be read. */
  retryReferences(): void;
  pickReference(reference: MediaReference): void;
  /** Asks AI to draw the step of the window with the picked image, in place of what the step has. */
  submitDrawing(): void;
  changeTitle(artifactId: string, title: string): void;
  /** It can be empty. */
  changeDescription(artifactId: string, description: string): void;
  /** Lets AI read the artifact when it creates or remakes another one, or not. */
  setAiAccess(artifactId: string, canRead: boolean): void;
  /** From the player, which ends its session, or from the session's end page: to the artifact. */
  closeSession(): void;
  /** Tries the voice or the microphone again after a problem. */
  retryPlayerVoice(): void;
  /** Opens the editor of a Session Log entry, or of a new one, with text left unsaved in it before. */
  openLogEntry(entry: LogEntry | null): void;
  editLogEntry(text: string): void;
  /** Closes the editor and forgets what was typed. */
  cancelLogEntry(): void;
  saveLogEntry(): void;
  editFeedback(kind: FeedbackKind, change: Partial<Pick<FeedbackDraft, "message" | "name" | "email">>): void;
  submitFeedback(kind: FeedbackKind): void;
  /** Asks the user first; confirmDelete deletes it. */
  askDelete(target: DeleteTarget): void;
  confirmDelete(): void;
  showToast(message: string, kind?: "error" | "notice"): void;
  dismissToast(): void;
  /** Shows an error and records it as client_error. */
  reportError(code: string, message: string): void;
}

export interface AppContextValue {
  mode: AppMode;
  state: AppState;
  actions: AppActions;
  data: DataLayer;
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
  login: () => Promise.resolve(),
  register: () => Promise.resolve(),
  logout: () => undefined,
  setTheme: () => undefined,
  setVoice: () => undefined,
  previewVoice: () => Promise.resolve(),
  stopPreview: () => undefined,
  openCreate: () => undefined,
  pickExample: () => undefined,
  editPrompt: () => undefined,
  submitCreate: () => undefined,
  editRemake: () => undefined,
  submitRemake: () => undefined,
  editManual: () => undefined,
  submitManual: () => undefined,
  startPlayer: () => undefined,
  playerCommand: () => undefined,
  changePlaylist: () => undefined,
  changeSteps: () => undefined,
  openDrawing: () => undefined,
  drawCurrentStep: () => undefined,
  retryReferences: () => undefined,
  pickReference: () => undefined,
  submitDrawing: () => undefined,
  changeTitle: () => undefined,
  changeDescription: () => undefined,
  setAiAccess: () => undefined,
  closeSession: () => undefined,
  retryPlayerVoice: () => undefined,
  openLogEntry: () => undefined,
  editLogEntry: () => undefined,
  cancelLogEntry: () => undefined,
  saveLogEntry: () => undefined,
  editFeedback: () => undefined,
  submitFeedback: () => undefined,
  askDelete: () => undefined,
  confirmDelete: () => undefined,
  showToast: () => undefined,
  dismissToast: () => undefined,
  reportError: () => undefined,
};
