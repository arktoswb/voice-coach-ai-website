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
  type ArtifactTask,
  type DataKinds,
  type LoginAnswer,
  type LogEntry,
  type UserSettings,
} from "../data/shapes";
import { createCoachVoice } from "../player/coachVoice";
import { createListener } from "../player/listener";
import { createPlayer, type FinishReason, type Player } from "../player/player";
import type { PlaylistSettings } from "../player/playlist";
import { sessionText } from "../player/sessionText";
import type { Flat } from "../telemetry/check";
import { createTelemetry } from "../telemetry/telemetry";
import { storedThemeId, storeThemeId, themeById } from "../theme/themes";
import type { AppActions, AppContextValue } from "./AppContext";
import { storedLogin, storeLogin, type Login } from "./login";
import { hashOf, openAt, samePlace, type Place } from "./routes";
import {
  EMPTY_CREATE,
  EMPTY_LOG_ENTRY,
  EMPTY_PLAYER,
  initialState,
  isFullScreen,
  reduce,
  sameScreen,
  START_SCREEN,
  type AppAction,
  type AppState,
  type CreateRequest,
  type DeleteTarget,
  type ScreenState,
} from "./state";

const DELETE_PATHS: Record<DeleteTarget["kind"], string> = { artifacts: "/artifacts", session_log: "/session-log" };

const sleep = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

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
  }

  // The services. A call that answers that the login is no longer valid ends it.
  const sessionId = telemetrySessionId();
  const plainApi = createApi({ sessionId, token: () => login?.token ?? null });
  const telemetry = createTelemetry({ api: plainApi, sessionId });
  telemetry.setUserId(state.userId);

  const loginLost = (error: unknown) => error instanceof ApiError && error.code === "not_logged_in";
  async function guarded<T>(token: string | undefined, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      if (loginLost(error) && token !== undefined && login?.token === token) {
        leave();
        reportError(codeOf(error), text("errors.login_lost"));
      }
      throw error;
    }
  }
  const api: Api = {
    json: (path, request) => guarded(request?.token ?? login?.token, () => plainApi.json(path, request)),
    raw: (path, request) => guarded(request?.token ?? login?.token, () => plainApi.raw(path, request)),
  };
  const data = createLiveData(api, (error, kept) => {
    if (loginLost(error)) return; // told by guarded()
    // With nothing to show instead, the screen itself says what failed.
    if (kept) report(error);
    else recordError(codeOf(error), messageOf(error));
  });

  // Errors.
  let toastId = 0;
  function showToast(message: string, kind: "error" | "notice" = "notice"): void {
    dispatch({ type: "toast", toast: { id: ++toastId, message, kind } });
  }
  function recordError(code: string, message: string): void {
    telemetry.track("client_error", {
      stateBefore: state.screen,
      data: { error_code: code, error_message: message },
    });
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
        return artifact ? { ...screen, ...artifactFields(artifact) } : screen;
      }
      case "session_log": {
        const entries = known("session_log");
        return entries ? { ...screen, session_count: entries.length } : screen;
      }
      case "player":
        return player?.screen() ?? screen;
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
    if (player && target.screen !== "player") {
      // Under a full screen the session waits. Any other screen ends it.
      if (!isFullScreen(target)) return leavePlayer(target, "exited", options);
      player.hold();
    }
    const before = state.screen;
    if (samePlace(before, target)) {
      dispatch({ type: "overlay", overlay: null });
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
  function startPlayer(artifactId: string): void {
    const stored = artifactById(known("artifacts") ?? [], artifactId);
    if (!stored || !login || player) return;
    // A choice made in the session before may still be on its way to the service.
    const playlist = { ...(unsaved.get(artifactId) ?? stored.document.playlist) };
    const artifact = { ...stored, document: { ...stored.document, playlist } };
    const session = createPlayer({
      artifact,
      createVoice: (onIssue) => createCoachVoice({ api, speaker, voiceId: () => state.voiceId, onIssue }),
      createListener,
      onChange: () => {
        if (player !== session) return;
        dispatch({ type: "player", player: session.view() });
        refreshScreens();
      },
      track: telemetry.track,
      onFinish: (reason) => {
        leavePlayer({ screen: "artifact", artifact_id: artifactId }, reason, { replace: true });
        // Over the next screen, since the session is over with its last step.
        if (reason === "completed") session.sayCompleted();
      },
    });
    player = session;
    dispatch({ type: "player", player: EMPTY_PLAYER });
    const stepCount = artifact.document.steps.length;
    go(session.screen(), {
      event: "player_started",
      eventData: { artifact_id: artifactId, step_count: stepCount },
    });
    session.start();
  }
  // Saves go one after another, so the last choice is the last one saved. A save replaces
  // the whole content, so it starts from the artifact as it is now: an edit made since the
  // session started, as in another tab, stays.
  let playlistSaves: Promise<void> = Promise.resolve();
  /** The newest choice for each artifact, until it is saved or could not be. */
  const unsaved = new Map<string, PlaylistSettings>();
  function savePlaylist(owner: Login, artifactId: string, playlist: PlaylistSettings): void {
    unsaved.set(artifactId, playlist);
    const path = `/artifacts/${encodeURIComponent(artifactId)}`;
    playlistSaves = playlistSaves.then(async () => {
      // A later choice for the same artifact is saved in its place.
      if (unsaved.get(artifactId) !== playlist) return;
      try {
        const now = await api.json<Artifact>(path, { token: owner.token });
        const { artifact: saved } = await api.json<{ artifact: Artifact }>(path, {
          method: "PUT",
          body: { ...contentOf(now), playlist },
          token: owner.token,
        });
        if (login === owner)
          data.update("artifacts", (all) => all.map((one) => (String(one.id) === artifactId ? saved : one)));
      } catch (error) {
        if (login === owner && !loginLost(error))
          reportError(codeOf(error), text("player.playlist_not_saved", { reason: messageOf(error) }));
      }
      // One made during the save has its own save to come.
      if (unsaved.get(artifactId) === playlist) unsaved.delete(artifactId);
    });
  }
  /** Ends the session, on the way to the screen after it, and saves it to the Session Log. */
  function leavePlayer(target: ScreenState, reason: FinishReason, options: GoOptions): void {
    const session = player!;
    const last = session.screen();
    player = null;
    const { artifact, seconds, stepsDone, steps } = session.stop();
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
    if (login) void saveSession(login, sessionText(artifact.document, { seconds, steps }, max_text_length));
  }
  async function saveSession(owner: Login, entryText: string): Promise<void> {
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
      showToast(text("player.logged"));
    } catch (error) {
      if (login === owner && !loginLost(error))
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
    // While the user is known: the end of their session is theirs.
    if (player) go({ screen: config["system/routes.json"].home }, { replace: true });
    login = null;
    storeLogin(null);
    speaker.stop();
    telemetry.setUserId(null);
    dispatch({ type: "user", userId: null });
    dispatch({ type: "voice", voiceId: null });
    dispatch({ type: "create", create: EMPTY_CREATE });
    dispatch({ type: "log_entry", logEntry: EMPTY_LOG_ENTRY });
    go(START_SCREEN);
    data.forgetUser();
  }

  // Settings. Calls go one after another, so the last choice is the last one saved, and
  // what the service holds shows once no call is left: also after a save that failed.
  function showSettings(settings: UserSettings): void {
    const themeId = themeById(settings.theme).id;
    storeThemeId(themeId);
    dispatch({ type: "theme", themeId });
    dispatch({ type: "voice", voiceId: settings.voice_id });
  }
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
  async function deleteNow({ kind, id }: DeleteTarget): Promise<void> {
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
    // Again, for a list read while the service was deleting.
    if (login === owner) change(without);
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
  function setCreate(create: CreateRequest): void {
    dispatch({ type: "create", create });
    refreshScreens();
  }
  function createFailed(prompt: string, taskId: string | null, code: string, message: string): void {
    // The service forgets a task after a while, also one that made its artifact.
    const reason =
      code === "artifact_task_not_found" ? text("create.forgotten") : text("create.failed", { reason: message });
    setCreate({ prompt, taskId, status: "failed", error: reason });
    // The create screen shows it. Anywhere else, a toast does.
    if (state.screen.screen === "create") recordError(code, reason);
    else reportError(code, reason);
  }
  // One wait at a time: a new one, for this task or another, ends the one before.
  let createTurn = 0;
  /** Whether this wait goes on: the create box still shows its task. */
  const awaited = (owner: Login, taskId: string, turn: number) =>
    login === owner && turn === createTurn && state.create.taskId === taskId;

  async function follow(owner: Login, first: ArtifactTask, turn: number): Promise<void> {
    let task = first;
    const started = Date.now();
    while (task.status === "pending" && task.client_polling) {
      const { interval_seconds, give_up_after_seconds } = task.client_polling;
      await sleep(interval_seconds);
      if (!awaited(owner, task.task_id, turn)) return;
      if (Date.now() - started > give_up_after_seconds * 1000)
        return setCreate({ ...state.create, status: "gave_up", error: null });
      try {
        task = await api.json<ArtifactTask>(`/artifact-tasks/${encodeURIComponent(task.task_id)}`);
      } catch (error) {
        // The service out of reach for a moment says nothing of the task: ask again.
        if (error instanceof ApiError && error.status === 0) continue;
        throw error;
      }
      if (!awaited(owner, task.task_id, turn)) return;
    }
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
    dispatch({ type: "create", create: EMPTY_CREATE });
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
    const { status } = state.create;
    const prompt = state.create.prompt.trim();
    const owner = login;
    if (!owner || !prompt || status === "starting" || status === "waiting") return;
    // The request the box shows. Another one in its place, or a logout, ends the wait for this one.
    let mine: CreateRequest = { prompt, taskId: null, status: "starting", error: null };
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
      const task = await api.json<ArtifactTask>(`/artifact-tasks/${encodeURIComponent(taskId)}`);
      if (!awaited(owner, taskId, turn)) return;
      setCreate({ ...state.create, prompt: task.prompt });
      await follow(owner, task, turn);
    } catch (error) {
      if (awaited(owner, taskId, turn)) createFailed(state.create.prompt, taskId, codeOf(error), messageOf(error));
    }
  }

  const actions: AppActions = {
    navigate: (screen) => go(screen),
    back: () => go(state.previousScreen ?? START_SCREEN, { replace: true }),
    openOverlay: (overlay) => dispatch({ type: "overlay", overlay }),
    closeOverlay: () => dispatch({ type: "overlay", overlay: null }),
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
      const body = { text: text("settings.voice_sample"), voice_id: voiceId };
      try {
        await speaker.play(
          async () => (await api.raw("/speech", { method: "POST", body })).arrayBuffer(),
          () => telemetry.track("voice_previewed", { stateBefore, data: { voice_id: voiceId } }),
        );
      } catch (error) {
        report(error);
      }
    },
    stopPreview: () => speaker.stop(),
    openCreate: () => {
      // AI goes on with a request that took too long: the box is free for another.
      if (state.create.status === "gave_up") dispatch({ type: "create", create: EMPTY_CREATE });
      go({ screen: "create" });
    },
    pickExample: ({ id, prompt }) => {
      dispatch({ type: "create", create: { ...EMPTY_CREATE, prompt } });
      go({ screen: "create" }, { event: "example_prompt_picked", eventData: { example_prompt_id: id, prompt } });
    },
    editPrompt: (prompt) => setCreate({ ...EMPTY_CREATE, prompt }),
    submitCreate: () => void submitCreate(),
    startPlayer,
    playerCommand: (command) => player?.command(command),
    changePlaylist: (change) => {
      if (!player || !login) return;
      savePlaylist(login, String(player.screen().artifact_id), player.changePlaylist(change));
    },
    retryPlayerVoice: () => player?.tryAgain(),
    openLogEntry,
    editLogEntry: (written) => dispatch({ type: "log_entry", logEntry: { ...state.logEntry, text: written } }),
    cancelLogEntry: closeLogEntry,
    saveLogEntry: () => void saveLogEntry(),
    askDelete: (target) => dispatch({ type: "ask_delete", target }),
    confirmDelete: () => {
      dispatch({ type: "overlay", overlay: null });
      if (state.deleteTarget) void deleteNow(state.deleteTarget);
    },
    showToast,
    dismissToast: () => dispatch({ type: "toast", toast: null }),
    reportError,
  };

  // The first screen, before anything is drawn.
  const openTask = routedTask(opened);
  if (openTask) state = { ...state, create: { ...EMPTY_CREATE, taskId: openTask, status: "waiting" } };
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
        if (player) go({ screen: "artifact", artifact_id: player.screen().artifact_id }, { replace: true });
      };
      window.addEventListener("pagehide", onPageHide);
      const stopTelemetry = telemetry.start();
      const stopData = data.subscribe(dataChanged);
      // The browser's back and forward buttons, and a URL typed over this one.
      const onMove = () => {
        const place = openAt(location.hash, login !== null, player?.screen() ?? null);
        const taskId = routedTask(place);
        if (taskId) dispatch({ type: "create", create: { ...EMPTY_CREATE, taskId, status: "waiting" } });
        go(place.screen, { previous: place.previous, replace: true });
        if (login && taskId) void resumeCreate(login, taskId);
      };
      window.addEventListener("popstate", onMove);
      open();
      return () => {
        player?.stop();
        player = null;
        window.removeEventListener("pagehide", onPageHide);
        stopTelemetry();
        stopData();
        window.removeEventListener("popstate", onMove);
      };
    },
  };
}
