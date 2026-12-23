// Rebuilds the app state from a session's events, one record at a time. This is the
// replay half of the rule in src/app/state.ts: the UI shows what telemetry recorded.

import { EMPTY_CREATE, reduce, sameScreen, type AppState, type ScreenState } from "../app/state";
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

/**
 * The state after one more record. index identifies a toast the record shows. A user
 * who logs in takes their settings, then the record's own settings apply over them.
 */
export function applyRecord(
  state: AppState,
  record: EventRecord,
  index: number,
  settings: SettingsByUser = {},
): AppState {
  let next = state;

  if (record.event === "user_logged_out") next = reduce(next, { type: "user", userId: null });
  else {
    const userId = userIdOf(record);
    if (userId && userId !== next.userId) next = withSettings(reduce(next, { type: "user", userId }), userId, settings);
  }

  // Where the user was when it happened, in case an earlier event was lost.
  const before = asScreen(record.state_before);
  if (before && !sameScreen(before, next.screen)) next = reduce(next, { type: "navigate", screen: before });
  const after = asScreen(record.state_after);
  if (after) next = reduce(next, { type: "navigate", screen: after });

  const data = record.event_data ?? {};

  // The settings: as the settings screen shows them, or as the server saved them.
  const shownSettings = [before, after].filter((screen) => screen?.screen === "settings");
  const savedSettings =
    record.event === "settings_changed" ? [{ theme: data.theme_after, voice_id: data.voice_id_after }] : [];
  for (const shown of [...shownSettings, ...savedSettings]) {
    if (typeof shown?.theme === "string") next = reduce(next, { type: "theme", themeId: themeById(shown.theme).id });
    if (typeof shown?.voice_id === "string") next = reduce(next, { type: "voice", voiceId: shown.voice_id });
  }

  // The create box. Its text is not recorded as typed, only as the request it sent.
  // create_finished is not used: it carries the time the request was sent, not its own.
  // A task that made an artifact shows as the move to it, and one that failed as a client_error.
  if (record.event === "example_prompt_picked" || record.event === "user_logged_out")
    next = reduce(next, { type: "create", create: EMPTY_CREATE });
  if (record.event === "create_requested") {
    const taskId = typeof data.task_id === "string" ? data.task_id : null;
    const prompt = typeof data.prompt === "string" ? data.prompt : "";
    next = reduce(next, { type: "create", create: { prompt, taskId, status: "waiting", error: null } });
  }
  if (next.create.status === "waiting" && before?.screen === "create" && after && after.screen !== "settings")
    next = reduce(next, { type: "create", create: EMPTY_CREATE });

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
  const states: AppState[] = [];
  let state = startOf(records, initial, current);
  records.forEach((record, index) => {
    state = applyRecord(state, record, index, current);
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
