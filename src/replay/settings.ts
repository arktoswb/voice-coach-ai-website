// The settings a replay shows each user in. Not everything as it was: what the session
// shows of the user's settings when it starts, else the user's settings now, as passed
// in with the session, else the defaults. Events in the session then change them as
// they did live.

import type { EventRecord } from "./records";

export interface UserSettings {
  theme?: string;
  voice_id?: string;
}

// User ids come from records, so lookups by id are of own keys only, and results are
// built with Object.fromEntries: an id such as __proto__ is then an ordinary id.
export type SettingsByUser = Record<string, UserSettings>;

export const ownOf = (byUser: SettingsByUser, id: string): UserSettings | undefined =>
  Object.hasOwn(byUser, id) ? byUser[id] : undefined;

export const SETTING_KEYS = ["theme", "voice_id"] as const;

/** The user's id in a record, as text, or null before login. */
export function userIdOf(record: EventRecord): string | null {
  return record.user_id == null ? null : String(record.user_id);
}

/** The users in the session, in the order they first appear. */
export function usersOf(records: EventRecord[]): string[] {
  return [...new Set(records.map(userIdOf).filter((id): id is string => id !== null))];
}

/**
 * Each user's settings at the start of the session, as far as its events show them:
 * the earliest value of each setting wins. A settings change shows the value before it;
 * the settings screen shows the values it was opened with.
 */
export function settingsFromEvents(records: EventRecord[]): SettingsByUser {
  const found = new Map<string, UserSettings>();
  for (const record of records) {
    const userId = userIdOf(record);
    if (!userId) continue;
    const known = found.get(userId) ?? {};
    found.set(userId, known);
    const take = (key: (typeof SETTING_KEYS)[number], value: unknown) => {
      if (known[key] === undefined && typeof value === "string") known[key] = value;
    };
    if (record.event === "settings_changed")
      for (const key of SETTING_KEYS) take(key, record.event_data?.[`${key}_before`]);
    for (const state of [record.state_before, record.state_after])
      if (state?.screen === "settings") for (const key of SETTING_KEYS) take(key, state[key]);
  }
  return Object.fromEntries(found);
}

/** The users whose start settings the session's events do not show in full. */
export function usersNeedingSettings(records: EventRecord[]): string[] {
  const fromEvents = settingsFromEvents(records);
  return usersOf(records).filter((id) => SETTING_KEYS.some((key) => ownOf(fromEvents, id)?.[key] === undefined));
}

/** The settings of every user in the session: the session's own first, then those passed in. */
export function settingsForSession(records: EventRecord[], passed: SettingsByUser = {}): SettingsByUser {
  const fromEvents = settingsFromEvents(records);
  return Object.fromEntries(
    usersOf(records).map((id) => [
      id,
      { ...stripUndefined(ownOf(passed, id) ?? {}), ...stripUndefined(ownOf(fromEvents, id) ?? {}) },
    ]),
  );
}

function stripUndefined(settings: UserSettings): UserSettings {
  return Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== undefined));
}
