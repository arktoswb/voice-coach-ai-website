// Rebuilds the app state from a session's events, one record at a time. This is the
// replay half of the rule in src/app/state.ts: the UI shows what telemetry recorded.

import {
  baseScreen,
  EMPTY_CREATE,
  EMPTY_PLAYER,
  reduce,
  sameScreen,
  type AppState,
  type ScreenState,
} from "../app/state";
import { config, PLAYER_ISSUES, type PlayerCommand } from "../core/config";
import { themeById } from "../theme/themes";
import type { EventRecord } from "./records";
import { ownOf, userIdOf, usersOf, type SettingsByUser } from "./settings";

function asScreen(state: EventRecord["state_after"]): ScreenState | null {
  return state && typeof state.screen === "string" ? (state as ScreenState) : null;
}

/**
 * The state in a user's settings. A user whose theme is unknown shows in the default
 * theme, and one whose voice is unknown with none picked, never in what a previous user
 * left: replay does not give one user's settings to another.
 */
function withSettings(state: AppState, userId: string | undefined, settings: SettingsByUser): AppState {
  if (!userId) return state;
  const own = ownOf(settings, userId);
  const themed = reduce(state, { type: "theme", themeId: themeById(own?.theme).id });
  return reduce(themed, { type: "voice", voiceId: own?.voice_id ?? null });
}

/** The prompt of each create request in the session, by its task. */
type Requests = ReadonlyMap<string, string>;

const textOf = (value: unknown): string | null => (typeof value === "string" ? value : null);

function requestsOf(records: EventRecord[]): Requests {
  const requests = new Map<string, string>();
  for (const { event, event_data: data } of records) {
    const taskId = textOf(data?.task_id);
    if (event === "create_requested" && taskId !== null) requests.set(taskId, textOf(data?.prompt) ?? "");
  }
  return requests;
}

/**
 * Moves to a screen a record names. A create screen records the task its box shows, so
 * the box keeps its request while the user is elsewhere, and changes when the screen
 * names another. Naming none counts only on coming to the screen: a request just sent
 * is not in its state yet.
 */
function moveTo(state: AppState, screen: ScreenState, requests: Requests): AppState {
  const next = reduce(state, { type: "navigate", screen });
  if (screen.screen !== "create") return next;
  const taskId = textOf(screen.task_id);
  const arrived = baseScreen(state).screen !== "create";
  if (taskId === next.create.taskId || (taskId === null && !arrived)) return next;
  const create =
    taskId === null
      ? EMPTY_CREATE
      : { prompt: requests.get(taskId) ?? "", taskId, status: "waiting" as const, error: null };
  return reduce(next, { type: "create", create });
}

/**
 * The state after one more record. index identifies a toast the record shows. A user
 * who logs in takes their settings, then the record's own settings apply over them.
 */
export function applyRecord(
  state: AppState,
  record: EventRecord,
  index: number,
  settings: SettingsByUser = {},
  requests: Requests = new Map(),
): AppState {
  let next = state;

  if (record.event === "user_logged_out") next = reduce(next, { type: "user", userId: null });
  else {
    const userId = userIdOf(record);
    if (userId && userId !== next.userId) next = withSettings(reduce(next, { type: "user", userId }), userId, settings);
  }

  // Where the user was when it happened, in case an earlier event was lost.
  const before = asScreen(record.state_before);
  if (before && !sameScreen(before, next.screen)) next = moveTo(next, before, requests);
  const after = asScreen(record.state_after);
  if (after) next = moveTo(next, after, requests);

  const data = record.event_data ?? {};

  // The settings: as the settings screen shows them, or as the server saved them.
  const shownSettings = [before, after].filter((screen) => screen?.screen === "settings");
  const savedSettings =
    record.event === "settings_changed" ? [{ theme: data.theme_after, voice_id: data.voice_id_after }] : [];
  for (const shown of [...shownSettings, ...savedSettings]) {
    if (typeof shown?.theme === "string") next = reduce(next, { type: "theme", themeId: themeById(shown.theme).id });
    if (typeof shown?.voice_id === "string") next = reduce(next, { type: "voice", voiceId: shown.voice_id });
  }

  // The create box. Its text is not recorded as typed, only as the example picked and the request sent.
  // create_finished is not used: it carries the time the request was sent, not its own.
  // A task that made an artifact shows as the move to it, and one that failed as a client_error.
  if (record.event === "example_prompt_picked")
    next = reduce(next, { type: "create", create: { ...EMPTY_CREATE, prompt: textOf(data.prompt) ?? "" } });
  if (record.event === "user_logged_out") next = reduce(next, { type: "create", create: EMPTY_CREATE });
  if (record.event === "create_requested") {
    const create = { prompt: textOf(data.prompt) ?? "", taskId: textOf(data.task_id), status: "waiting" as const };
    next = reduce(next, { type: "create", create: { ...create, error: null } });
  }

  // The player's problems stay until they are over or it closes, also under settings. What was heard shows with its own event only.
  if (baseScreen(next).screen !== "player" || record.event === "player_started") {
    if (next.player !== EMPTY_PLAYER) next = reduce(next, { type: "player", player: EMPTY_PLAYER });
  } else {
    let { issues } = next.player;
    const issue = PLAYER_ISSUES.find((known) => known === data.issue);
    if (issue && record.event === "player_issue" && !issues.includes(issue)) issues = [...issues, issue];
    if (record.event === "player_issue_resolved") issues = issues.filter((known) => known !== issue);
    const said = textOf(data.heard_shown);
    const command = Object.hasOwn(config["content/player.json"].commands, String(data.command))
      ? (data.command as PlayerCommand)
      : null;
    next = reduce(next, {
      type: "player",
      player: { ...next.player, issues, heard: said === null ? null : { text: said, command } },
    });
  }

  if (record.event === "client_error") {
    const message = String(data.error_message ?? data.error_code ?? record.event);
    if (before?.screen === "create")
      // The create screen shows its own error, where others show a toast.
      next = reduce(next, { type: "create", create: { ...next.create, status: "failed", error: message } });
    else next = reduce(next, { type: "toast", toast: { id: index, message, kind: "error" } });
  }
  return next;
}

/** The state before the first record: in the session's first user's settings. */
export function startOf(records: EventRecord[], initial: AppState, settings: SettingsByUser = {}): AppState {
  return withSettings(initial, usersOf(records)[0], settings);
}

/**
 * The state after each record, in order. Before anyone logs in, the session shows in
 * its first user's settings: the theme the browser most likely kept from them. A
 * settings change in the session is kept for that user's next login.
 */
export function statesOf(records: EventRecord[], initial: AppState, settings: SettingsByUser = {}): AppState[] {
  // Keyed by user ids from records, so with no prototype: an id such as __proto__ is an
  // ordinary key, and a write for it changes only this object.
  const current: SettingsByUser = Object.assign(Object.create(null), structuredClone(settings));
  const requests = requestsOf(records);
  const states: AppState[] = [];
  let state = startOf(records, initial, current);
  records.forEach((record, index) => {
    state = applyRecord(state, record, index, current, requests);
    const userId = userIdOf(record);
    if (record.event === "settings_changed" && userId) {
      const data = record.event_data ?? {};
      const known = (current[userId] ??= {});
      if (typeof data.theme_after === "string") known.theme = data.theme_after;
      if (typeof data.voice_id_after === "string") known.voice_id = data.voice_id_after;
    }
    states.push(state);
  });
  return states;
}
