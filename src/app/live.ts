// Live mode, apart from React: one store of the state, the services, and the actions
// that change the state, call the service and record events. LiveApp.tsx draws it.

import { ApiError, createApi, type Api } from "../core/api";
import { createSpeaker, type Speaker } from "../core/audio";
import { config } from "../core/config";
import { telemetrySessionId } from "../core/session";
import { text } from "../core/text";
import { codeOf, createLiveData, messageOf } from "../data/live";
import {
  artifactById,
  artifactFields,
  contentOf,
  type Artifact,
  type ArtifactStep,
  type ArtifactTask,
  type DataKinds,
  type LoginAnswer,
  type LogEntry,
  type MediaKind,
  type MediaReference,
  type StepMediaTask,
  type UserSettings,
} from "../data/shapes";
import { findStep, placeOfStep, kindOf, withMedia, type StepPlace, type StepsChange } from "../data/steps";
import { createCoachVoice, type CoachVoice } from "../player/coachVoice";
import { createListener } from "../player/listener";
import { createPlayer, type FinishReason, type Player } from "../player/player";
import { withChange } from "../player/playlist";
import { sessionText } from "../player/sessionText";
import type { Flat } from "../telemetry/check";
import { createTelemetry } from "../telemetry/telemetry";
import { storedThemeId, storeThemeId, themeById } from "../theme/themes";
import { mediaTaskPath, taskPath, untilDone } from "./aiTask";
import type { AppActions, AppContextValue } from "./AppContext";
import { storedLogin, storeLogin, type Login } from "./login";
import { hashOf, openAt, samePlace, type Place } from "./routes";
import {
  baseScreen,
  EMPTY_FEEDBACK,
  EMPTY_LOG_ENTRY,
  EMPTY_MANUAL,
  EMPTY_PLAYER,
  EMPTY_REQUEST,
  initialState,
  isBusy,
  isFeedback,
  isFullScreen,
  MANUAL_ID,
  reduce,
  sameScreen,
  START_SCREEN,
  type AiRequest,
  type AppAction,
  type AppState,
  type DeleteTarget,
  type DrawingDraft,
  type FeedbackDraft,
  type FeedbackKind,
  type ManualDraft,
  type ScreenState,
  type StepDrawing,
} from "./state";

type RowTarget = DeleteTarget & { kind: "artifacts" | "session_log" };
const DELETE_PATHS: Record<RowTarget["kind"], string> = { artifacts: "/artifacts", session_log: "/session-log" };
const FEEDBACK_PATHS: Record<FeedbackKind, string> = {
  feature_request: "/feature-requests",
  contact_message: "/contact-messages",
};

/** A part of an artifact that the user changed: its content, or whether AI can read it, which is saved by its own call. */
type ArtifactChange = Partial<
  StepsChange & Pick<Artifact["document"], "title" | "description" | "playlist" | "ai_can_read">
>;

export interface Live extends Omit<AppContextValue, "state"> {
  getState(): AppState;
  subscribe(onChange: () => void): () => void;
  /** Follows the browser and sends telemetry until the returned function is called. */
  start(): () => void;
}

/** Makes the live app from what the tab kept and the URL. Nothing is called or sent before start(). */
export function createLive(speaker: Speaker = createSpeaker()): Live {
  let login = storedLogin();
  let player: Player | null = null;
  /** The session that ended last, as its end page shows it. */
  let sessionDone: ScreenState | null = null;
  const opened = openAt(location.hash, login !== null);

  // The store. A dispatch shows in getState at once, so an action can go on from it.
  const listeners = new Set<() => void>();
  let state: AppState = {
    ...initialState(themeById(login?.settings.theme ?? storedThemeId()).id),
    userId: login?.user.id ?? null,
    userName: login?.user.name ?? null,
    voiceId: login?.settings.voice_id ?? null,
  };
  function dispatch(action: AppAction): void {
    const next = reduce(state, action);
    if (next === state) return;
    state = next;
    for (const listener of [...listeners]) listener();
    dropCopies();
  }

  // The services. A call that answers that the login is no longer valid ends it.
  const sessionId = telemetrySessionId();
  const plainApi = createApi({ sessionId, token: () => login?.token ?? null });
  const telemetry = createTelemetry({ api: plainApi, sessionId });
  telemetry.setUserId(state.userId);

  const loginLost = (error: unknown) => error instanceof ApiError && error.code === "not_logged_in";
  function endLostLogin(error: unknown): void {
    leave();
    reportError(codeOf(error), text("errors.login_lost"));
  }
  async function guarded<T>(token: string | undefined, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      // While the user is being deleted, another call can learn of it first: deleteUser() tells it.
      if (loginLost(error) && token !== undefined && login?.token === token && !state.deletingUser) endLostLogin(error);
      throw error;
    }
  }
  const api: Api = {
    json: (path, request) => guarded(request?.token ?? login?.token, () => plainApi.json(path, request)),
    raw: (path, request) => guarded(request?.token ?? login?.token, () => plainApi.raw(path, request)),
  };
  /** The hidden artifacts that steps written by hand are drawn in, and whose they are. One that is deleted stays here with no owner, so no list read meanwhile shows it. */
  const copies = new Map<string, Login | null>();
  /** Deletes those nothing needs any more. What was drawn in them stays in the service. */
  function dropCopies(closing = false): void {
    for (const [id, owner] of copies) {
      const used =
        state.drawings.some(({ copy }) => String(copy?.id) === id) ||
        (state.overlay === "draw_step" && String(state.drawingDraft?.copy?.id) === id);
      if (!owner || (used && !closing)) continue;
      copies.set(id, null);
      plainApi
        .json(`/artifacts/${encodeURIComponent(id)}`, { method: "DELETE", token: owner.token, keepalive: closing })
        .catch((error) => console.warn("a working copy was not deleted", error));
    }
  }
  /** Changes of artifacts by id, until they are saved or could not be. */
  const unsaved = new Map<string, ArtifactChange>();
  /** What the service holds for each of those. */
  const saved = new Map<string, Artifact["document"]>();
  /** Those that wait a moment for more changes, and whose they are. */
  const toSave = new Map<string, Login>();
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let artifactSaves: Promise<unknown> = Promise.resolve();
  /** The one on its way now, which a closing page takes over. */
  let saving: { artifactId: string; abort: AbortController } | null = null;
  /** Artifacts whose save was taken over, until it is answered. */
  const closingSaves = new Set<string>();
  const data = createLiveData(
    api,
    (error, kept) => {
      if (loginLost(error)) return; // told by guarded()
      // With nothing to show instead, the screen itself says what failed.
      if (kept) report(error);
      else recordError(codeOf(error), messageOf(error));
    },
    (artifacts) => artifacts.filter(({ id }) => !copies.has(String(id))).map(withUnsaved),
  );
  /** An artifact as the service holds it, with the changes on their way to it. */
  function withUnsaved(artifact: Artifact): Artifact {
    const change = unsaved.get(String(artifact.id));
    if (!change) return artifact;
    saved.set(String(artifact.id), artifact.document);
    return { ...artifact, document: { ...artifact.document, ...change } };
  }

  // Errors.
  let toastId = 0;
  function showToast(message: string, kind: "error" | "notice" = "notice"): void {
    dispatch({ type: "toast", toast: { id: ++toastId, message, kind } });
  }
  function recordError(code: string, message: string, about: Flat = {}): void {
    telemetry.track("client_error", {
      stateBefore: state.screen,
      data: { error_code: code, error_message: message, ...about },
    });
  }
  /** What was asked for in a box or a form failed, and it says so: shown when it is on the screen. Anywhere else, a toast does too. */
  function requestFailed(code: string, message: string, shown: boolean, about: Flat): void {
    if (!shown) showToast(message, "error");
    recordError(code, message, about);
  }
  function reportError(code: string, message: string): void {
    showToast(message, "error");
    recordError(code, message);
  }
  function report(error: unknown): void {
    if (!loginLost(error)) reportError(codeOf(error), messageOf(error));
  }

  // Screens. describe() gives a screen the fields telemetry records for it, from what is known now.
  function known<K extends keyof DataKinds>(kind: K): DataKinds[K] | null {
    const loaded = data.get(kind);
    return loaded.status === "ready" ? loaded.value : null;
  }
  function describe(screen: ScreenState): ScreenState {
    switch (screen.screen) {
      case "artifact_list": {
        const artifacts = known("artifacts");
        return artifacts ? { ...screen, artifact_count: artifacts.length } : screen;
      }
      case "artifact": {
        const artifact = artifactById(known("artifacts") ?? [], screen.artifact_id);
        const described: ScreenState = { ...screen, ...(artifact ? artifactFields(artifact) : {}) };
        // Only what its remake box shows: a URL can name a task that is done.
        delete described.remake_task_id;
        const taskId = state.remakes.get(String(screen.artifact_id))?.taskId;
        return taskId ? { ...described, remake_task_id: taskId } : described;
      }
      case "session_log": {
        const entries = known("session_log");
        return entries ? { ...screen, session_count: entries.length } : screen;
      }
      case "player":
        return player?.screen() ?? screen;
      case "session_done":
        return sessionDone ?? screen;
      case "create":
        return { screen: "create", ...(state.create.taskId ? { task_id: state.create.taskId } : {}) };
      case "settings":
        return { ...screen, theme: state.themeId, ...(state.voiceId ? { voice_id: state.voiceId } : {}) };
      default:
        return screen;
    }
  }
  function writeUrl(replace: boolean): void {
    const hash = hashOf(state.screen, state.previousScreen);
    if (hash === null || hash === location.hash) return;
    if (replace) history.replaceState(null, "", hash);
    else history.pushState(null, "", hash);
  }
  /** Keeps the fields of the shown screens, and their URL, in step with what is known. */
  function refreshScreens(): void {
    const screen = describe(state.screen);
    const previousScreen = state.previousScreen && describe(state.previousScreen);
    if (sameScreen(screen, state.screen) && sameScreen(previousScreen, state.previousScreen)) return;
    dispatch({ type: "fields", screen, previousScreen });
    writeUrl(true);
  }

  /** Data was read or changed. The first that a screen shows is recorded, for one recorded without it. */
  function dataChanged(): void {
    const before = state.screen;
    refreshScreens();
    if (Object.keys(state.screen).length > Object.keys(before).length)
      telemetry.track("screen_loaded", { stateBefore: before, stateAfter: state.screen });
  }

  interface GoOptions {
    previous?: ScreenState | null;
    /** Takes the place of the current entry in the browser's history. */
    replace?: boolean;
    /** The event that records the move, when it is not a plain screen_viewed. */
    event?: string;
    eventData?: Flat;
  }
  function go(target: ScreenState, options: GoOptions = {}): void {
    saveChanges();
    if (player && target.screen !== "player") {
      // Under a full screen the session waits. Any other screen ends it.
      if (!isFullScreen(target)) return leavePlayer(target, "exited", options);
      player.hold();
    }
    const before = state.screen;
    if (samePlace(before, target)) {
      closeOverlay();
      // A URL can keep settings open and name another screen under it. The user is still on
      // settings, so this is no screen_viewed.
      const { previous } = options;
      if (previous && state.previousScreen && !samePlace(previous, state.previousScreen))
        dispatch({ type: "fields", screen: state.screen, previousScreen: describe(previous) });
      refreshScreens();
      writeUrl(true);
      return;
    }
    if (before.screen === "settings") speaker.stop();
    // AI goes on with a remake that took too long, and the page shows the artifact as it is now.
    if (target.screen === "artifact" && remakeOf(String(target.artifact_id)).status === "gave_up")
      dispatch({ type: "remake", artifactId: String(target.artifact_id), remake: null });
    // A form that was sent opens empty the next time.
    if (isFeedback(target.screen) && state.feedback[target.screen].status === "sent")
      dispatch({ type: "feedback", kind: target.screen, feedback: EMPTY_FEEDBACK });
    dispatch({
      type: "navigate",
      screen: describe(target),
      previous: options.previous ? describe(options.previous) : undefined,
    });
    writeUrl(options.replace ?? false);
    if (target.screen === "player") player?.release();
    telemetry.track(options.event ?? "screen_viewed", {
      stateBefore: before,
      stateAfter: state.screen,
      data: options.eventData,
    });
  }

  // The coach player: one session at a time, of the artifact as it was when it started.
  let coachVoice: CoachVoice | null = null;
  function startPlayer(artifactId: string): void {
    // With the changes that are still on their way to the service.
    const artifact = artifactById(known("artifacts") ?? [], artifactId);
    if (!artifact || !login || player) return;
    // The last words of the session before, which may still be on their way.
    coachVoice?.stop();
    const session = createPlayer({
      artifact,
      createVoice: (onIssue) =>
        (coachVoice = createCoachVoice({ api, speaker, voiceId: () => state.voiceId, onIssue })),
      createListener,
      onChange: () => {
        if (player !== session) return;
        dispatch({ type: "player", player: session.view() });
        refreshScreens();
      },
      track: telemetry.track,
      onFinish: (reason) => {
        leavePlayer({ screen: "session_done", artifact_id: artifactId }, reason, { replace: true });
        // Over the next screen, since the session is over with its last step.
        if (reason === "completed") session.sayCompleted();
      },
    });
    player = session;
    dispatch({ type: "player", player: EMPTY_PLAYER });
    const stepCount = artifact.document.steps.length;
    go(session.screen(), {
      // Done again from its end page, so the back button still leads to the artifact.
      replace: state.screen.screen === "session_done",
      event: "player_started",
      eventData: { artifact_id: artifactId, step_count: stepCount },
    });
    session.start();
  }
  // Changes of artifacts: they show at once, and go back when they could not be saved.
  // Saves go one after another, so the last change is the last one saved. A save replaces
  // the whole content, so it starts from the artifact as it is now: another part of it
  // edited meanwhile, as in another tab, stays.
  function showDocument(artifactId: string, document: Artifact["document"]): void {
    data.update("artifacts", (all) => all.map((one) => (String(one.id) === artifactId ? { ...one, document } : one)));
  }
  function changeArtifact(owner: Login, artifactId: string, change: ArtifactChange): void {
    const shown = artifactById(known("artifacts") ?? [], artifactId);
    if (shown && !unsaved.has(artifactId)) saved.set(artifactId, shown.document);
    unsaved.set(artifactId, { ...unsaved.get(artifactId), ...change });
    if (shown) showDocument(artifactId, { ...shown.document, ...change });
    toSave.set(artifactId, owner);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveChanges, config["content/artifact_editing.json"].save_after_seconds * 1000);
  }
  /** Saves now what waits for more changes. closing: the page goes away, and no answer can be waited for. */
  function saveChanges(closing = false): void {
    clearTimeout(saveTimer);
    if (closing) saveAtClose();
    for (const [artifactId, owner] of toSave)
      artifactSaves = artifactSaves.then(() => saveArtifact(owner, artifactId, false));
    toSave.clear();
  }
  /** Whether the browser sends it after the page is gone. */
  const outlivesPage = (content: Record<string, unknown>) =>
    new TextEncoder().encode(JSON.stringify(content)).length <= config["telemetry/sending.json"].keepalive_max_bytes;
  /** Whether closing the page now could lose a change, since its artifact is too long to be sent then. */
  function losesChanges(): boolean {
    const shown = known("artifacts") ?? [];
    return [...unsaved.keys()].some((id) => {
      const artifact = artifactById(shown, id);
      return artifact !== undefined && !outlivesPage(contentOf(artifact));
    });
  }
  /**
   * Sends every change at once. A save under way may end with the page, and nothing in line
   * behind it would be sent. Each call has all the artifact's changes, so it takes the place
   * of them. If the page comes back, later saves wait for these.
   */
  function saveAtClose(): void {
    const owner = login;
    if (!owner) return;
    for (const artifactId of unsaved.keys()) {
      if (closingSaves.has(artifactId) && !toSave.has(artifactId)) continue;
      if (!artifactById(known("artifacts") ?? [], artifactId)) continue;
      toSave.delete(artifactId);
      if (saving?.artifactId === artifactId) saving.abort.abort();
      closingSaves.add(artifactId);
      const sent = saveArtifact(owner, artifactId, true).finally(() => closingSaves.delete(artifactId));
      artifactSaves = Promise.all([artifactSaves, sent]);
    }
  }
  async function saveArtifact(owner: Login, artifactId: string, closing: boolean): Promise<void> {
    const change = unsaved.get(artifactId);
    // Saved already, with one made later, or by the closing page.
    if (!change || (!closing && closingSaves.has(artifactId))) return;
    const abort = new AbortController();
    const { signal } = abort;
    if (!closing) saving = { artifactId, abort };
    const path = `/artifacts/${encodeURIComponent(artifactId)}`;
    const { token } = owner;
    const { ai_can_read, ...content } = change;
    async function saveAccess(): Promise<Artifact> {
      const body = { ai_can_read };
      return api.json<Artifact>(`${path}/ai-access`, { method: "PUT", body, token, keepalive: closing, signal });
    }
    async function saveContent(): Promise<{ artifact: Artifact; repairs: string[] }> {
      const now = (closing && current()) || (await api.json<Artifact>(path, { token, signal }));
      const body = { ...contentOf(now), ...content, ...withoutDrawn(artifactId, content.steps ?? now.document.steps) };
      return api.json(path, {
        method: "PUT",
        body,
        token,
        // The browser refuses one that is too long. Without it, it may still get through.
        keepalive: closing && outlivesPage(body),
        signal,
      });
    }
    const current = () => (login === owner ? artifactById(known("artifacts") ?? [], artifactId) : undefined);
    let failed = false;
    try {
      const accessSave = ai_can_read === undefined ? null : saveAccess();
      // One after the other, so the last answer has both. A closing page can only send them at once.
      const accessFirst = closing ? null : await accessSave;
      // It stays when the content is not saved after it.
      if (accessFirst && !signal.aborted) saved.set(artifactId, accessFirst.document);
      const [accessSaved, contentSaved] = await Promise.all([
        accessSave,
        Object.keys(content).length > 0 ? saveContent() : null,
      ]);
      const artifact = (contentSaved?.artifact ?? accessSaved)!;
      if (accessSaved) artifact.document.ai_can_read = accessSaved.document.ai_can_read;
      const repairs = contentSaved?.repairs ?? [];
      if (signal.aborted) return;
      saved.set(artifactId, artifact.document);
      if (login === owner) {
        data.update("artifacts", (all) => all.map((one) => (String(one.id) === artifactId ? artifact : one)));
        if (repairs.length > 0) showToast(text("artifact.repaired", { repairs: repairs.join(". ") }));
      }
    } catch (error) {
      if (signal.aborted) return;
      failed = true;
      if (login === owner && !loginLost(error)) {
        const message = player && change.playlist && !change.steps ? "player.playlist_not_saved" : "artifact.not_saved";
        reportError(codeOf(error), text(message, { reason: messageOf(error) }));
      }
    }
    // One made during the save holds this one too, and has its own save to come.
    const later = unsaved.get(artifactId) === change ? undefined : unsaved.get(artifactId);
    if (!later) unsaved.delete(artifactId);
    const document = saved.get(artifactId);
    if (current() && document && (later || failed)) showDocument(artifactId, { ...document, ...later });
  }
  /** Ends the session, on the way to the screen after it, and saves it to the Session Log. */
  function leavePlayer(target: ScreenState, reason: FinishReason, options: GoOptions): void {
    const session = player!;
    const last = session.screen();
    player = null;
    const { artifact, seconds, stepsDone, steps } = session.stop();
    const ended: ScreenState = {
      screen: "session_done",
      artifact_id: String(artifact.id),
      artifact_title: artifact.document.title,
      steps_done: stepsDone,
      session_seconds: Math.round(seconds),
    };
    sessionDone = ended;
    // Settings can be over the player: what ends is the player under it.
    dispatch({ type: "fields", screen: last, previousScreen: null });
    dispatch({ type: "player", player: EMPTY_PLAYER });
    go(target, {
      ...options,
      event: "player_finished",
      eventData: {
        artifact_id: String(artifact.id),
        finish_reason: reason,
        duration_ms: Math.round(seconds * 1000),
        steps_done: stepsDone,
        step_count: Number(last.step_count),
      },
    });
    const { max_text_length } = config["content/session_log.json"];
    if (login) void saveSession(login, ended, sessionText(artifact.document, { seconds, steps }, max_text_length));
  }
  /** Says on the session's end page how saving it went. False when the user is not there. */
  function showLogged(ended: ScreenState, logged: boolean): boolean {
    if (sessionDone !== ended) return false;
    sessionDone = { ...ended, logged };
    dataChanged();
    return baseScreen(state).screen === "session_done";
  }
  async function saveSession(owner: Login, ended: ScreenState, entryText: string): Promise<void> {
    try {
      const entry = await api.json<LogEntry>("/session-log", {
        method: "POST",
        body: { text: entryText },
        token: owner.token,
        // The user can leave the player by closing the page.
        keepalive: true,
      });
      if (login !== owner) return;
      data.update("session_log", (entries) => [entry, ...entries]);
      if (!showLogged(ended, true)) showToast(text("player.logged"));
    } catch (error) {
      if (login !== owner || loginLost(error)) return;
      showLogged(ended, false);
      reportError(codeOf(error), text("player.not_logged", { reason: messageOf(error) }));
    }
  }

  // Login.
  function enter(answer: LoginAnswer): Promise<void> {
    const { id, name, settings } = answer.user;
    const entered: Login = { token: answer.token, user: { id: String(id), name }, settings };
    login = entered;
    storeLogin(entered);
    data.forgetUser();
    telemetry.setUserId(entered.user.id);
    dispatch({ type: "user", userId: entered.user.id, userName: name });
    showSettings(settings);
    // The list is read first, so the user sees it whole and its event records its count.
    return data.load("artifacts").then(() => {
      if (login === entered) go({ screen: config["system/routes.json"].home }, { replace: true });
    });
  }
  async function enterWith(path: string, body: unknown): Promise<void> {
    try {
      await enter(await api.json<LoginAnswer>(path, { method: "POST", body }));
    } catch (error) {
      report(error);
    }
  }
  /** Back to the login screen with nothing left of the user but their theme. */
  function leave(): void {
    saveChanges();
    // While the user is known: the end of their session is theirs.
    if (player) go({ screen: config["system/routes.json"].home }, { replace: true });
    login = null;
    sessionDone = null;
    storeLogin(null);
    speaker.stop();
    telemetry.setUserId(null);
    dispatch({ type: "user", userId: null });
    dispatch({ type: "voice", voiceId: null });
    dispatch({ type: "forget_drafts" });
    go(START_SCREEN);
    data.forgetUser();
  }

  /** Deletes the user with everything of theirs. Asked for and confirmed before. */
  async function deleteUser(owner: Login): Promise<void> {
    if (state.deletingUser) return;
    dispatch({ type: "deleting_user", deleting: true });
    // What they did before goes first. What could not be sent is dropped once they are gone.
    await telemetry.flush();
    try {
      await api.json("/users/me", { method: "DELETE", token: owner.token });
    } catch (error) {
      dispatch({ type: "deleting_user", deleting: false });
      if (login !== owner) return;
      if (loginLost(error)) return endLostLogin(error);
      reportError(codeOf(error), text("delete_user.failed", { reason: messageOf(error) }));
      return;
    }
    telemetry.forgetUser(owner.user.id);
    dispatch({ type: "deleting_user", deleting: false });
    data.update("login_users", (users) => users.filter((user) => String(user.id) !== owner.user.id));
    if (login !== owner) return;
    // Nothing of theirs is saved any more: neither a change nor the session under the settings.
    clearTimeout(saveTimer);
    toSave.clear();
    unsaved.clear();
    saving?.abort.abort();
    player?.stop();
    player = null;
    dispatch({ type: "player", player: EMPTY_PLAYER });
    leave();
    showToast(text("delete_user.done", { name: owner.user.name }));
  }

  // Settings. Calls go one after another, so the last choice is the last one saved, and
  // what the service holds shows once no call is left: also after a save that failed.
  function showSettings(settings: UserSettings): void {
    const themeId = themeById(settings.theme).id;
    storeThemeId(themeId);
    dispatch({ type: "theme", themeId });
    dispatch({ type: "voice", voiceId: settings.voice_id });
  }
  /** The voice sample that plays. */
  let sample: object | null = null;
  let settingsCalls: Promise<void> = Promise.resolve();
  let lastSettingsCall = 0;
  function callSettings(owner: Login, change?: Partial<UserSettings>): void {
    const call = ++lastSettingsCall;
    settingsCalls = settingsCalls.then(async () => {
      try {
        owner.settings = await api.json<UserSettings>("/users/me/settings", {
          token: owner.token,
          ...(change ? { method: "PATCH", body: change } : {}),
        });
      } catch (error) {
        // A failed read changes nothing the user sees: the settings kept with the login stay.
        if (change && login === owner) report(error);
      }
      if (login !== owner) return;
      storeLogin(owner);
      if (call === lastSettingsCall) showSettings(owner.settings);
    });
  }

  // Deleting. The row goes at once, and comes back if the service did not delete it.
  async function deleteNow({ kind, id }: RowTarget): Promise<void> {
    type Row = { id: string | number };
    const change = (edit: (rows: Row[]) => Row[]) => data.update(kind, (rows) => edit(rows) as typeof rows);
    const without = (rows: Row[]) => rows.filter((row) => String(row.id) !== id);
    const rows: Row[] = known(kind) ?? [];
    const index = rows.findIndex((row) => String(row.id) === id);
    const owner = login;
    change(without);
    try {
      await api.json(`${DELETE_PATHS[kind]}/${encodeURIComponent(id)}`, { method: "DELETE" });
    } catch (error) {
      if (login !== owner) return;
      // Already deleted, as in another tab, is what the user wanted.
      if (!(error instanceof ApiError && error.status === 404)) {
        if (index >= 0) change((now) => [...without(now).slice(0, index), rows[index], ...without(now).slice(index)]);
        report(error);
        return;
      }
    }
    if (login !== owner) return;
    // Again, for a list read while the service was deleting.
    change(without);
    if (kind === "artifacts") {
      dispatch({ type: "remake", artifactId: id, remake: null });
      dispatch({ type: "drawings", drawings: state.drawings.filter(({ artifactId }) => artifactId !== id) });
    }
  }

  // Writing a Session Log entry. What was typed stays until it is saved or cancelled.
  function openLogEntry(entry: LogEntry | null): void {
    const id = entry && String(entry.id);
    const { logEntry } = state;
    if (logEntry.saving && logEntry.id !== id) return;
    // A save that runs keeps its draft: a new one could be edited, and closed when the save ends.
    if (logEntry.id !== id || (!logEntry.saving && logEntry.text === logEntry.settled)) {
      const written = entry?.text ?? "";
      dispatch({ type: "log_entry", logEntry: { ...EMPTY_LOG_ENTRY, id, text: written, settled: written } });
    }
    dispatch({ type: "overlay", overlay: "log_entry" });
  }
  /** Its words stay while the editor animates out, but not for the next time. */
  function closeLogEntry(): void {
    if (state.overlay === "log_entry") dispatch({ type: "overlay", overlay: null });
    const { logEntry } = state;
    dispatch({ type: "log_entry", logEntry: { ...logEntry, settled: logEntry.text, saving: false, error: null } });
  }
  async function saveLogEntry(): Promise<void> {
    const owner = login;
    const { id, text: written, saving } = state.logEntry;
    if (!owner || saving || !written.trim()) return;
    dispatch({ type: "log_entry", logEntry: { ...state.logEntry, saving: true, error: null } });
    try {
      const saved = await api.json<LogEntry>(id === null ? "/session-log" : `/session-log/${encodeURIComponent(id)}`, {
        method: id === null ? "POST" : "PUT",
        body: { text: written },
      });
      if (login !== owner) return;
      data.update("session_log", (entries) =>
        id === null ? [saved, ...entries] : entries.map((entry) => (String(entry.id) === id ? saved : entry)),
      );
      closeLogEntry();
    } catch (error) {
      if (login !== owner) return;
      const message = messageOf(error);
      dispatch({ type: "log_entry", logEntry: { ...state.logEntry, saving: false, error: message } });
      // The editor shows it. Closed meanwhile, a toast does.
      if (state.overlay === "log_entry") recordError(codeOf(error), message);
      else reportError(codeOf(error), message);
    }
  }

  // Creating. The task runs in the service: the website polls it, also after a refresh.
  function setCreate(create: AiRequest): void {
    dispatch({ type: "create", create });
    refreshScreens();
  }
  function createFailed(prompt: string, taskId: string | null, code: string, message: string): void {
    // The service forgets a task after a while, also one that made its artifact.
    const reason =
      code === "artifact_task_not_found" ? text("create.forgotten") : text("create.failed", { reason: message });
    setCreate({ prompt, taskId, status: "failed", error: reason });
    const task: Flat = taskId === null ? {} : { task_id: taskId };
    requestFailed(code, reason, state.screen.screen === "create", { ai_request: "create", ...task });
  }
  // One wait at a time: a new one, for this task or another, ends the one before.
  let createTurn = 0;
  /** Whether this wait goes on: the create box still shows its task. */
  const awaited = (owner: Login, taskId: string, turn: number) =>
    login === owner && turn === createTurn && state.create.taskId === taskId;

  async function follow(owner: Login, first: ArtifactTask, turn: number): Promise<void> {
    const task = await untilDone(api, first, (taskId) => awaited(owner, taskId, turn));
    if (!task) return;
    if (task === "gave_up") return setCreate({ ...state.create, status: "gave_up", error: null });
    if (task.status === "failed")
      return createFailed(
        task.prompt,
        task.task_id,
        task.error?.code ?? "unknown",
        task.error?.message ?? text("errors.unknown"),
      );
    finished(task);
  }
  function finished({ artifact }: ArtifactTask): void {
    const onScreen = state.screen.screen === "create";
    if (artifact)
      data.update("artifacts", (artifacts) =>
        artifactById(artifacts, artifact.id) ? artifacts : [artifact, ...artifacts],
      );
    dispatch({ type: "create", create: EMPTY_REQUEST });
    // In place of the create screen, so Back does not return to a request that is done.
    if (onScreen)
      go(
        artifact
          ? { screen: "artifact", artifact_id: String(artifact.id) }
          : { screen: config["system/routes.json"].home },
        { replace: true },
      );
    else {
      refreshScreens();
      if (artifact) showToast(text("create.ready", { title: artifact.document.title }));
    }
  }
  async function submitCreate(): Promise<void> {
    const prompt = state.create.prompt.trim();
    const owner = login;
    if (!owner || !prompt || isBusy(state.create)) return;
    // The request the box shows. Another one in its place, or a logout, ends the wait for this one.
    let mine: AiRequest = { prompt, taskId: null, status: "starting", error: null };
    const turn = ++createTurn;
    setCreate(mine);
    try {
      const task = await api.json<ArtifactTask>("/artifact-tasks/create", { method: "POST", body: { prompt } });
      if (state.create !== mine) return;
      mine = { ...mine, taskId: task.task_id, status: "waiting" };
      setCreate(mine);
      await follow(owner, task, turn);
    } catch (error) {
      if (state.create === mine) createFailed(prompt, mine.taskId, codeOf(error), messageOf(error));
    }
  }
  /** The task a URL names on its create screen, also one under settings, unless the create box shows it already. */
  function routedTask(place: Place): string | null {
    const create = [place.screen, place.previous].find((screen) => screen?.screen === "create");
    const taskId = create?.task_id ? String(create.task_id) : null;
    return taskId === state.create.taskId ? null : taskId;
  }
  /** Goes on with the task the URL names, as after a refresh while it ran, or the browser's back button. */
  async function resumeCreate(owner: Login, taskId: string): Promise<void> {
    const turn = ++createTurn;
    try {
      const task = await api.json<ArtifactTask>(taskPath(taskId));
      if (!awaited(owner, taskId, turn)) return;
      setCreate({ ...state.create, prompt: task.prompt });
      await follow(owner, task, turn);
    } catch (error) {
      if (awaited(owner, taskId, turn)) createFailed(state.create.prompt, taskId, codeOf(error), messageOf(error));
    }
  }

  // Remaking. Each artifact has its own box and its own wait, and stays as it is until its
  // remake is done.
  const remakeOf = (artifactId: string) => state.remakes.get(artifactId) ?? EMPTY_REQUEST;
  function setRemake(artifactId: string, remake: AiRequest | null): void {
    dispatch({ type: "remake", artifactId, remake });
    refreshScreens();
  }
  /** An edit while AI works would cancel the remake: the service keeps one of the two. */
  const isLocked = (artifactId: string) => isBusy(remakeOf(artifactId));
  const isOnPage = (artifactId: string) =>
    state.screen.screen === "artifact" && String(state.screen.artifact_id) === artifactId;
  function remakeFailed(
    artifactId: string,
    prompt: string,
    taskId: string | null,
    code: string,
    message: string,
  ): void {
    const reason =
      code === "artifact_task_not_found" ? text("remake.forgotten") : text("remake.failed", { reason: message });
    setRemake(artifactId, { prompt, taskId, status: "failed", error: reason });
    const task: Flat = taskId === null ? {} : { task_id: taskId };
    requestFailed(code, reason, isOnPage(artifactId), { ai_request: "remake", artifact_id: artifactId, ...task });
  }
  async function followRemake(owner: Login, artifactId: string, first: ArtifactTask): Promise<void> {
    const task = await untilDone(
      api,
      first,
      (taskId) => login === owner && remakeOf(artifactId).taskId === taskId && isBusy(remakeOf(artifactId)),
    );
    if (!task) return;
    if (task === "gave_up") return setRemake(artifactId, { ...remakeOf(artifactId), status: "gave_up", error: null });
    if (task.status === "failed") {
      const { code, message } = task.error ?? { code: "unknown", message: text("errors.unknown") };
      return remakeFailed(artifactId, task.prompt, task.task_id, code, message);
    }
    remade(artifactId, task);
  }
  function remade(artifactId: string, { artifact, saved_as }: ArtifactTask): void {
    const stateBefore = state.screen;
    const onPage = isOnPage(artifactId);
    dispatch({ type: "remake", artifactId, remake: null });
    // Deleted since, as in another tab.
    if (!artifact) {
      refreshScreens();
      return void data.load("artifacts");
    }
    const isNew = saved_as === "new";
    const id = String(artifact.id);
    const shown = withUnsaved(artifact);
    data.update("artifacts", (all) =>
      artifactById(all, id) ? all.map((one) => (String(one.id) === id ? shown : one)) : [shown, ...all],
    );
    refreshScreens();
    const event = "remake_shown";
    const eventData = { artifact_id: artifactId, saved_as: isNew ? "new" : "replaced" };
    // Back leads to the artifact it came from, which is still there.
    if (onPage && isNew) go({ screen: "artifact", artifact_id: id }, { event, eventData });
    else telemetry.track(event, { stateBefore, stateAfter: state.screen, data: eventData });
    showToast(text(isNew ? "remake.ready_new" : "remake.ready", { title: artifact.document.title }));
  }
  async function submitRemake(artifactId: string): Promise<void> {
    const owner = login;
    const artifact = artifactById(known("artifacts") ?? [], artifactId);
    const prompt = remakeOf(artifactId).prompt.trim();
    if (!owner || !artifact || !prompt || isBusy(remakeOf(artifactId))) return;
    let mine: AiRequest = { prompt, taskId: null, status: "starting", error: null };
    setRemake(artifactId, mine);
    try {
      // AI starts from what the service holds, and an edit saved later would cancel the remake.
      saveChanges();
      await artifactSaves;
      if (remakeOf(artifactId) !== mine) return;
      const body = { artifact_id: artifact.id, prompt };
      const task = await api.json<ArtifactTask>("/artifact-tasks/remake", { method: "POST", body });
      if (remakeOf(artifactId) !== mine) return;
      // The service answers a remake of this artifact that already runs, as from another tab.
      if (task.prompt !== prompt) showToast(text("remake.earlier"));
      mine = { ...mine, prompt: task.prompt, taskId: task.task_id, status: "waiting" };
      setRemake(artifactId, mine);
      await followRemake(owner, artifactId, task);
    } catch (error) {
      if (login === owner && remakeOf(artifactId) === mine)
        remakeFailed(artifactId, mine.prompt, mine.taskId, codeOf(error), messageOf(error));
    }
  }
  /** The remake a URL names on its artifact's page, also one under settings. */
  function routedRemake(place: Place): { artifactId: string; taskId: string } | null {
    const page = [place.screen, place.previous].find((screen) => screen?.screen === "artifact");
    return page?.remake_task_id ? { artifactId: String(page.artifact_id), taskId: String(page.remake_task_id) } : null;
  }
  /**
   * Goes on with the remake of a page the browser's back button opened, as one that ran
   * before a refresh elsewhere. Only one still running: the history also keeps the tasks
   * that ended, and those were told when they did.
   */
  async function rejoinRemake(owner: Login, artifactId: string, taskId: string): Promise<void> {
    if (remakeOf(artifactId).taskId === taskId) return;
    const task = await api.json<ArtifactTask>(taskPath(taskId)).catch(() => null);
    if (task?.status !== "pending" || String(task.artifact_id) !== artifactId) return;
    if (login !== owner || isBusy(remakeOf(artifactId))) return;
    setRemake(artifactId, { prompt: task.prompt, taskId, status: "waiting", error: null });
    await resumeRemake(owner, artifactId, taskId);
  }
  /** Goes on with the remake the URL names, as after a refresh while it ran. */
  async function resumeRemake(owner: Login, artifactId: string, taskId: string): Promise<void> {
    const waits = () => login === owner && remakeOf(artifactId).taskId === taskId;
    try {
      const task = await api.json<ArtifactTask>(taskPath(taskId));
      if (!waits()) return;
      // A URL typed by hand can name another artifact's task.
      if (String(task.artifact_id) !== artifactId) return setRemake(artifactId, null);
      setRemake(artifactId, { ...remakeOf(artifactId), prompt: task.prompt });
      await followRemake(owner, artifactId, task);
    } catch (error) {
      if (waits()) remakeFailed(artifactId, remakeOf(artifactId).prompt, taskId, codeOf(error), messageOf(error));
    }
  }

  // Drawing steps. Each has its own task, and the artifact can be edited meanwhile, but for
  // the words of a step being drawn.
  const drawingsOf = (artifactId: string) => state.drawings.filter((drawing) => drawing.artifactId === artifactId);
  /**
   * Steps to save, without the media of those being drawn: the service then keeps what it
   * has, which may be newer than what is known here.
   */
  function withoutDrawn(artifactId: string, steps: ArtifactStep[]): { steps: ArtifactStep[] } {
    const drawn = new Set(drawingsOf(artifactId).map(({ place }) => findStep(steps, place)));
    return { steps: steps.map((step, index) => (drawn.has(index) ? { ...step, media: undefined } : step)) };
  }
  let lastDrawing = 0;
  const drawingNow = (id: number) => state.drawings.find((drawing) => drawing.id === id);
  function endDrawing(id: number): void {
    dispatch({ type: "drawings", drawings: state.drawings.filter((one) => one.id !== id) });
  }
  const stepsOf = (artifactId: string): ArtifactStep[] =>
    (artifactId === MANUAL_ID
      ? state.manual.steps
      : artifactById(known("artifacts") ?? [], artifactId)?.document.steps) ?? [];
  const isSaving = (artifactId: string) => (artifactId === MANUAL_ID ? state.manual.saving : isLocked(artifactId));
  /** Saves what is written by hand so far as a hidden artifact, for AI to draw one of its steps in. */
  async function makeCopy(owner: Login, place: StepPlace): Promise<StepDrawing["copy"]> {
    const body = manualContent(state.manual, state.manual.title.trim() || text("create_manual.untitled"));
    const { artifact } = await api.json<{ artifact: Artifact }>("/artifacts", { method: "POST", body });
    copies.set(String(artifact.id), owner);
    const { steps } = artifact.document;
    const at = findStep(steps, place) ?? place.index;
    return steps[at] ? { id: artifact.id, place: placeOfStep(steps, at) } : null;
  }
  /** Puts what was drawn in a copy on the step written by hand, or, created meanwhile, on the artifact's. */
  async function showDrawnInCopy(owner: Login, id: number, media: NonNullable<StepMediaTask["media"]>): Promise<void> {
    await manualSave;
    const drawing = drawingNow(id);
    if (login !== owner || !drawing) return;
    const { artifactId, place } = drawing;
    if (artifactId === MANUAL_ID) {
      setManual({ ...state.manual, steps: withMedia(state.manual.steps, place, media) });
      return endDrawing(id);
    }
    if (!known("artifacts")) await data.load("artifacts");
    endDrawing(id);
    const document = artifactById(known("artifacts") ?? [], artifactId)?.document;
    if (login !== owner || !document) return;
    const steps = withMedia(document.steps, place, media);
    changeArtifact(owner, artifactId, { steps, step_kind: kindOf(steps) });
    saveChanges();
    if (player && String(player.screen().artifact_id) === artifactId) player.showMedia(place, media);
  }
  /** Puts what was drawn on the step, wherever it is by now, also in a change not saved yet. */
  function showDrawn({ artifactId, place }: StepDrawing, media: NonNullable<StepMediaTask["media"]>): void {
    const change = unsaved.get(artifactId);
    if (change?.steps) unsaved.set(artifactId, { ...change, steps: withMedia(change.steps, place, media) });
    const document = saved.get(artifactId);
    if (document) saved.set(artifactId, { ...document, steps: withMedia(document.steps, place, media) });
    const shown = artifactById(known("artifacts") ?? [], artifactId);
    if (shown) showDocument(artifactId, { ...shown.document, steps: withMedia(shown.document.steps, place, media) });
    if (player && String(player.screen().artifact_id) === artifactId) player.showMedia(place, media);
  }
  const isDrawn = (artifactId: string, steps: ArtifactStep[], index: number) =>
    drawingsOf(artifactId).some(({ place }) => findStep(steps, place) === index);
  /** Saves the edits made so far, since the service reads the step it holds. Gives its place there, or null when it is gone. */
  async function savedPlace(
    { artifactId, place }: Pick<StepDrawing, "artifactId" | "place">,
    waits: () => boolean,
  ): Promise<StepPlace | null> {
    do {
      saveChanges();
      await artifactSaves;
    } while (waits() && toSave.has(artifactId));
    const steps = artifactById(known("artifacts") ?? [], artifactId)?.document.steps ?? [];
    // The service may have changed its words as it saved them.
    const at = findStep(steps, place) ?? place.index;
    return steps[at] ? placeOfStep(steps, at) : null;
  }

  // The window that asks for the reference image first.
  function setDrawingDraft(drawingDraft: DrawingDraft): void {
    dispatch({ type: "drawing_draft", drawingDraft });
  }
  function openDrawing(artifactId: string, index: number, kind: MediaKind): void {
    const steps = stepsOf(artifactId);
    if (!login || !steps[index] || isSaving(artifactId) || isDrawn(artifactId, steps, index)) return;
    dispatch({ type: "overlay", overlay: "draw_step" });
    void readReferences({ artifactId, place: placeOfStep(steps, index), kind });
  }
  /** The session waits under the window, and stays paused after it. */
  function drawCurrentStep(kind: MediaKind): void {
    if (!player || isFullScreen(state.screen)) return;
    const artifactId = String(player.screen().artifact_id);
    const steps = artifactById(known("artifacts") ?? [], artifactId)?.document.steps ?? [];
    // The artifact may have changed since the session started.
    const index = findStep(steps, player.place());
    if (index === null) return showToast(text("step_media.step_gone"), "error");
    openDrawing(artifactId, index, kind);
    if (state.overlay === "draw_step") player.hold();
  }
  function closeOverlay(): void {
    dispatch({ type: "overlay", overlay: null });
    releasePlayer();
  }
  /** Lets the session listen again, unless something over it still holds it. */
  function releasePlayer(): void {
    if (!isFullScreen(state.screen) && state.overlay !== "draw_step") player?.release();
  }
  async function readReferences(asked: Pick<StepDrawing, "artifactId" | "place" | "kind">): Promise<void> {
    const owner = login;
    if (!owner) return;
    const { artifactId, place, kind } = asked;
    const byHand = artifactId === MANUAL_ID;
    const id = ++lastDrawing;
    let mine: DrawingDraft = { id, artifactId, copy: null, place, kind, references: null, picked: null, error: null };
    setDrawingDraft(mine);
    const waits = () => state.drawingDraft === mine;
    try {
      const copy = byHand ? await makeCopy(owner, place) : null;
      const now = byHand ? (copy?.place ?? null) : await savedPlace(mine, waits);
      // Closed meanwhile, the window needs no copy.
      if (!waits()) return dropCopies();
      if (!now) throw new ApiError(409, "step_media_step_not_found", text("step_media.step_gone"));
      mine = { ...mine, copy, place: byHand ? place : now };
      setDrawingDraft(mine);
      if (byHand && state.overlay !== "draw_step") return;
      const { references } = await api.json<{ references: MediaReference[] }>(
        `/artifacts/${encodeURIComponent(copy?.id ?? artifactId)}/steps/${now.index}/references`,
      );
      if (waits()) setDrawingDraft({ ...mine, references, picked: references[0] ?? null });
    } catch (error) {
      if (!waits() || loginLost(error)) return;
      const message = text("step_media.references_failed", { reason: messageOf(error) });
      setDrawingDraft({ ...mine, error: message });
      // Closed meanwhile, there is nothing left to tell.
      if (state.overlay === "draw_step")
        requestFailed(codeOf(error), message, true, {
          ai_request: "step_media",
          ...(byHand ? {} : { artifact_id: artifactId }),
        });
    }
  }
  function submitDrawing(): void {
    const draft = state.drawingDraft;
    if (state.overlay !== "draw_step" || !draft?.picked) return;
    const { id, artifactId, copy, place, kind, picked } = draft;
    // Before the window closes, which would leave a copy unused.
    void drawStep({ id, artifactId, copy, place, kind }, picked.reference);
    closeOverlay();
  }
  async function drawStep(asked: StepDrawing, reference: MediaReference["reference"]): Promise<void> {
    const { id, artifactId, copy, kind } = asked;
    const owner = login;
    const steps = stepsOf(artifactId);
    const index = findStep(steps, asked.place);
    if (!owner || isSaving(artifactId) || (index !== null && isDrawn(artifactId, steps, index))) return;
    dispatch({ type: "drawings", drawings: [...state.drawings, asked] });
    let taskId: string | null = null;
    const waits = () => login === owner && drawingNow(id) !== undefined;
    const failed = (code: string, reason: string) => {
      const now = drawingNow(id) ?? asked;
      endDrawing(id);
      const message = text("step_media.failed", { step: now.place.text, reason });
      const task: Flat = taskId === null ? {} : { task_id: taskId };
      const about: Flat = now.artifactId === MANUAL_ID ? {} : { artifact_id: now.artifactId };
      requestFailed(code, message, false, { ai_request: "step_media", ...about, ...task });
    };
    try {
      const place = copy?.place ?? (await savedPlace(asked, waits));
      if (!waits()) return;
      if (!place) return failed("step_media_step_not_found", text("step_media.step_gone"));
      if (!copy)
        dispatch({
          type: "drawings",
          drawings: state.drawings.map((one) => (one.id === id ? { ...one, place } : one)),
        });
      const artifact = artifactById(known("artifacts") ?? [], artifactId);
      const body = {
        artifact_id: copy?.id ?? artifact?.id,
        step_index: place.index,
        step_text: place.text,
        kind,
        reference,
      };
      const first = await api.json<StepMediaTask>("/step-media-tasks", { method: "POST", body });
      taskId = first.task_id;
      if (!waits()) return;
      const task = await untilDone(api, first, waits, mediaTaskPath);
      if (!task) return;
      if (task === "gave_up") {
        // The copy goes, and what AI may still draw in it.
        if (copy) return failed("step_media_gave_up", text("step_media.too_long"));
        endDrawing(id);
        return showToast(text("step_media.gave_up", { step: place.text }));
      }
      if (task.status === "failed" || !task.media)
        return failed(task.error?.code ?? "unknown", task.error?.message ?? text("errors.unknown"));
      if (copy) return await showDrawnInCopy(owner, id, task.media);
      // A save answered after this could bring back what the step showed before.
      await artifactSaves;
      const drawing = drawingNow(id);
      if (!waits() || !drawing) return;
      showDrawn(drawing, task.media);
      endDrawing(id);
      // For the rest of the artifact, such as when it was changed.
      void data.load("artifacts");
    } catch (error) {
      if (waits()) failed(codeOf(error), messageOf(error));
    }
  }

  // Creating by hand. Nothing is saved before the user asks, and what they wrote stays until then.
  function setManual(manual: ManualDraft): void {
    dispatch({ type: "manual", manual });
  }
  /** What is written, as the service takes it. */
  const manualContent = ({ quiz, steps, step_kind }: ManualDraft, title: string) => ({
    title,
    step_kind,
    steps: quiz ? steps : steps.map((step) => ({ ...step, answer: undefined })),
  });
  /** The one under way, which what was drawn meanwhile waits for. */
  let manualSave: Promise<void> = Promise.resolve();
  async function submitManual(): Promise<void> {
    const owner = login;
    const { title, steps, saving } = state.manual;
    if (!owner || saving || !title.trim() || steps.length === 0) return;
    const mine: ManualDraft = { ...state.manual, saving: true, error: null };
    setManual(mine);
    try {
      const body = manualContent(mine, title.trim());
      const answer = await api.json<{ artifact: Artifact; repairs: string[] }>("/artifacts", { method: "POST", body });
      if (state.manual !== mine) return;
      const { artifact, repairs } = answer;
      data.update("artifacts", (all) => (artifactById(all, artifact.id) ? all : [artifact, ...all]));
      // What AI still draws goes on for the artifact just created.
      const artifactId = String(artifact.id);
      const drawings = state.drawings.map((one) => (one.artifactId === MANUAL_ID ? { ...one, artifactId } : one));
      dispatch({ type: "drawings", drawings });
      setManual(EMPTY_MANUAL);
      const onPage = state.screen.screen === "create_manual";
      // In place of the form, so Back does not return to one that is done.
      if (onPage) go({ screen: "artifact", artifact_id: String(artifact.id) }, { replace: true });
      if (repairs.length > 0) showToast(text("artifact.repaired", { repairs: repairs.join(". ") }));
      else if (!onPage) showToast(text("create.ready", { title: artifact.document.title }));
    } catch (error) {
      if (state.manual !== mine) return;
      const reason = text("create_manual.failed", { reason: messageOf(error) });
      setManual({ ...mine, saving: false, error: reason });
      requestFailed(codeOf(error), reason, state.screen.screen === "create_manual", { form: "create_manual" });
    }
  }

  // Feature requests and contact messages. The service records the ones it takes.
  function setFeedback(kind: FeedbackKind, feedback: FeedbackDraft): void {
    dispatch({ type: "feedback", kind, feedback });
  }
  async function submitFeedback(kind: FeedbackKind): Promise<void> {
    const draft = state.feedback[kind];
    if (draft.status !== "draft" || !draft.message.trim() || (kind === "feature_request" && !login)) return;
    const mine: FeedbackDraft = { ...draft, status: "sending", error: null };
    setFeedback(kind, mine);
    const [name, email] = [draft.name.trim(), draft.email.trim()];
    const from = kind === "contact_message" ? { ...(name ? { name } : {}), ...(email ? { email } : {}) } : {};
    try {
      await api.json(FEEDBACK_PATHS[kind], { method: "POST", body: { ...from, message: draft.message } });
      if (state.feedback[kind] !== mine) return;
      setFeedback(kind, { ...EMPTY_FEEDBACK, status: "sent" });
      // The form says it. Closed meanwhile, a toast does.
      if (state.screen.screen !== kind) showToast(text(`${kind}.sent`));
    } catch (error) {
      if (state.feedback[kind] !== mine) return;
      const reason = text(`${kind}.failed`, { reason: messageOf(error) });
      setFeedback(kind, { ...draft, error: reason });
      requestFailed(codeOf(error), reason, state.screen.screen === kind, { form: kind });
    }
  }

  const actions: AppActions = {
    navigate: (screen) => go(screen),
    back: () => go(state.previousScreen ?? START_SCREEN, { replace: true }),
    openOverlay: (overlay) => dispatch({ type: "overlay", overlay }),
    closeOverlay,
    login: (userId) => enterWith("/auth/login", { user_id: userId }),
    register: (name) => enterWith("/users", { name }),
    logout: () => {
      // The user is logged out here whatever the service answers: it only records it.
      api.json("/auth/logout", { method: "POST" }).catch((error) => {
        if (!loginLost(error)) console.warn("logout was not recorded by the service", error);
      });
      leave();
    },
    setTheme: (themeId) => {
      dispatch({ type: "theme", themeId });
      storeThemeId(themeId);
      if (login) callSettings(login, { theme: themeId });
    },
    setVoice: (voiceId) => {
      if (!login) return;
      dispatch({ type: "voice", voiceId });
      callSettings(login, { voice_id: voiceId });
    },
    previewVoice: async (voiceId) => {
      const stateBefore = state.screen;
      const inUse: Flat = state.voiceId === null ? {} : { current_voice_id: state.voiceId };
      const body = { text: text("settings.voice_sample"), voice_id: voiceId };
      const mine = {};
      sample = mine;
      // From the panel next to the player: the session waits, as it does under the settings window.
      player?.hold();
      try {
        await speaker.play(
          async () => (await api.raw("/speech", { method: "POST", body })).arrayBuffer(),
          () => telemetry.track("voice_previewed", { stateBefore, data: { ...inUse, voice_id: voiceId } }),
        );
      } catch (error) {
        report(error);
      }
      // Unless another sample took its place, or a screen over the player still holds it.
      if (sample !== mine) return;
      sample = null;
      releasePlayer();
    },
    stopPreview: () => speaker.stop(),
    openCreate: () => {
      // AI goes on with a request that took too long: the box is free for another.
      if (state.create.status === "gave_up") dispatch({ type: "create", create: EMPTY_REQUEST });
      go({ screen: "create" });
    },
    pickExample: ({ id, prompt }) => {
      dispatch({ type: "create", create: { ...EMPTY_REQUEST, prompt } });
      const eventData = { example_prompt_id: id, prompt };
      const before = state.screen;
      if (before.screen !== "create") return go({ screen: "create" }, { event: "example_prompt_picked", eventData });
      refreshScreens();
      telemetry.track("example_prompt_picked", { stateBefore: before, stateAfter: state.screen, data: eventData });
    },
    editPrompt: (prompt) => setCreate({ ...EMPTY_REQUEST, prompt }),
    submitCreate: () => void submitCreate(),
    editRemake: (artifactId, prompt) => {
      if (!isBusy(remakeOf(artifactId))) setRemake(artifactId, { ...EMPTY_REQUEST, prompt });
    },
    submitRemake: (artifactId) => void submitRemake(artifactId),
    editManual: (change) => {
      if (!state.manual.saving) setManual({ ...state.manual, ...change, error: null });
    },
    submitManual: () => void (manualSave = submitManual()),
    startPlayer,
    playerCommand: (command) => {
      // A command ends a voice sample the session waits for.
      if (sample && !isFullScreen(state.screen)) {
        sample = null;
        speaker.stop();
        player?.release();
      }
      player?.command(command);
    },
    changePlaylist: (change) => {
      if (!login) return;
      if (player) {
        const artifactId = String(player.screen().artifact_id);
        if (isLocked(artifactId)) return;
        const playlist = { ...player.changePlaylist(change) };
        changeArtifact(login, artifactId, { playlist });
        return saveChanges();
      }
      // Before the start, on the artifact's page.
      const artifact = artifactById(known("artifacts") ?? [], state.screen.artifact_id);
      if (state.screen.screen !== "artifact" || !artifact || isLocked(String(artifact.id))) return;
      const stateBefore = state.screen;
      changeArtifact(login, String(artifact.id), { playlist: { ...withChange(artifact.document.playlist, change) } });
      saveChanges();
      refreshScreens();
      telemetry.track("player_playlist_changed", {
        stateBefore,
        stateAfter: state.screen,
        data: { artifact_id: String(artifact.id) },
      });
    },
    changeSteps: (artifactId, change) => {
      if (login && !isLocked(artifactId)) changeArtifact(login, artifactId, { ...change });
    },
    openDrawing,
    drawCurrentStep,
    retryReferences: () => {
      if (state.drawingDraft?.error) void readReferences(state.drawingDraft);
    },
    pickReference: (picked) => {
      if (state.drawingDraft) setDrawingDraft({ ...state.drawingDraft, picked });
    },
    submitDrawing,
    changeTitle: (artifactId, title) => {
      if (login && title.trim() && !isLocked(artifactId)) changeArtifact(login, artifactId, { title: title.trim() });
    },
    changeDescription: (artifactId, description) => {
      if (login && !isLocked(artifactId)) changeArtifact(login, artifactId, { description: description.trim() });
    },
    setAiAccess: (artifactId, canRead) => {
      if (!login) return;
      changeArtifact(login, artifactId, { ai_can_read: canRead });
      saveChanges();
    },
    closeSession: () => go({ screen: "artifact", artifact_id: baseScreen(state).artifact_id }, { replace: true }),
    retryPlayerVoice: () => player?.tryAgain(),
    openLogEntry,
    editLogEntry: (written) => dispatch({ type: "log_entry", logEntry: { ...state.logEntry, text: written } }),
    cancelLogEntry: closeLogEntry,
    saveLogEntry: () => void saveLogEntry(),
    editFeedback: (kind, change) => {
      const draft = state.feedback[kind];
      if (draft.status === "draft") setFeedback(kind, { ...draft, ...change, error: null });
    },
    submitFeedback: (kind) => void submitFeedback(kind),
    askDelete: (target) => dispatch({ type: "ask_delete", target }),
    confirmDelete: () => {
      dispatch({ type: "overlay", overlay: null });
      const { deleteTarget: target } = state;
      if (!target) return;
      const { kind } = target;
      if (kind !== "user") void deleteNow({ ...target, kind });
      // The one the dialog named, should another be logged in by now.
      else if (login?.user.id === target.id) void deleteUser(login);
    },
    showToast,
    dismissToast: () => dispatch({ type: "toast", toast: null }),
    reportError,
  };

  // The first screen, before anything is drawn.
  const openTask = routedTask(opened);
  if (openTask) state = { ...state, create: { ...EMPTY_REQUEST, taskId: openTask, status: "waiting" } };
  const openRemake = routedRemake(opened);
  if (openRemake) {
    const { artifactId, taskId } = openRemake;
    const remake: AiRequest = { ...EMPTY_REQUEST, taskId, status: "waiting" };
    state = reduce(state, { type: "remake", artifactId, remake });
  }
  state = { ...state, screen: describe(opened.screen), previousScreen: opened.previous && describe(opened.previous) };

  let isOpen = false;
  function open(): void {
    // Once per page load, also under StrictMode's second effect run.
    if (isOpen) return;
    isOpen = true;
    writeUrl(true);
    telemetry.track("app_opened", { stateAfter: state.screen, data: { restored: opened.restored } });
    if (!login) return;
    callSettings(login);
    if (state.create.taskId) void resumeCreate(login, state.create.taskId);
    if (openRemake) void resumeRemake(login, openRemake.artifactId, openRemake.taskId);
  }

  return {
    mode: "live",
    actions,
    data,
    api,
    telemetry,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      // Before telemetry's own listener, which sends what this one records. A page that
      // comes back from the browser's cache shows the artifact.
      const onPageHide = () => {
        saveChanges(true);
        dropCopies(true);
        if (player) go({ screen: "artifact", artifact_id: player.screen().artifact_id }, { replace: true });
      };
      window.addEventListener("pagehide", onPageHide);
      // The browser asks whether to leave, and the change is saved meanwhile.
      const onBeforeUnload = (event: BeforeUnloadEvent) => {
        if (!losesChanges()) return;
        saveChanges();
        event.preventDefault();
      };
      window.addEventListener("beforeunload", onBeforeUnload);
      const stopTelemetry = telemetry.start();
      const stopData = data.subscribe(dataChanged);
      // The browser's back and forward buttons, and a URL typed over this one.
      const onMove = () => {
        const place = openAt(location.hash, login !== null, player?.screen() ?? baseScreen(state));
        const taskId = routedTask(place);
        if (taskId) dispatch({ type: "create", create: { ...EMPTY_REQUEST, taskId, status: "waiting" } });
        go(place.screen, { previous: place.previous, replace: true });
        if (login && taskId) void resumeCreate(login, taskId);
        const remake = routedRemake(place);
        if (login && remake) void rejoinRemake(login, remake.artifactId, remake.taskId);
      };
      window.addEventListener("popstate", onMove);
      open();
      return () => {
        player?.stop();
        player = null;
        clearTimeout(saveTimer);
        window.removeEventListener("pagehide", onPageHide);
        window.removeEventListener("beforeunload", onBeforeUnload);
        stopTelemetry();
        stopData();
        window.removeEventListener("popstate", onMove);
      };
    },
  };
}
