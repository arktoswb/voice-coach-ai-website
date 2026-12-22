// Rebuilds the app state from a session's events, one record at a time. This is the
// replay half of the rule in src/app/state.ts: the UI shows what telemetry recorded.

import { reduce, type AppState, type ScreenState } from "../app/state";
import { themeById } from "../theme/themes";
import type { EventRecord } from "./records";
import { ownOf, userIdOf, usersOf, type SettingsByUser } from "./settings";

function asScreen(state: EventRecord["state_after"]): ScreenState | null {
  return state && typeof state.screen === "string" ? (state as ScreenState) : null;
}

function sameScreen(a: ScreenState, b: ScreenState): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => a[key] === b[key]);
}

/**
 * The state in a user's settings. A user whose theme is unknown shows in the default
 * theme, never in the one a previous user left: replay does not give one user's
 * settings to another.
 */
function withSettings(state: AppState, userId: string | undefined, settings: SettingsByUser): AppState {
  if (!userId) return state;
  return reduce(state, { type: "theme", themeId: themeById(ownOf(settings, userId)?.theme).id });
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

  // The theme: as the settings screen shows it, or as the server saved it.
  for (const shown of [before, after]) {
    const theme = shown?.screen === "settings" ? shown.theme : undefined;
    if (typeof theme === "string") next = reduce(next, { type: "theme", themeId: themeById(theme).id });
  }
  const savedTheme = record.event === "settings_changed" ? record.event_data?.theme_after : undefined;
  if (typeof savedTheme === "string") next = reduce(next, { type: "theme", themeId: themeById(savedTheme).id });

  if (record.event === "client_error") {
    const data = record.event_data ?? {};
    const message = String(data.error_message ?? data.error_code ?? record.event);
    next = reduce(next, { type: "toast", toast: { id: index, message, kind: "error" } });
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
