import { describe, expect, it } from "vitest";
import { initialState } from "../../src/app/state";
import { config } from "../../src/core/config";
import { startOf, statesOf } from "../../src/replay/fold";
import { buildTimeline, parseRecords, type EventRecord } from "../../src/replay/records";
import { settingsForSession, settingsFromEvents, usersNeedingSettings } from "../../src/replay/settings";
import { allThemes } from "../../src/theme/themes";
import session from "../fixtures/session.json";

const records = buildTimeline(parseRecords(session), config["web_tools/replay.json"].max_gap_ms).records;
const defaultTheme = config["content/themes.json"].default;
const [themeA, themeB, themeC] = allThemes.filter((t) => t.id !== defaultTheme).map((t) => t.id);

const event = (fields: Partial<EventRecord> & { event: string }, i: number): EventRecord => ({
  event_id: `e${i}`,
  emitter: "website",
  time_server: `2026-12-07T09:00:0${i}Z`,
  time_user: `2026-12-07T10:00:0${i}+01:00`,
  ...fields,
});

describe("replay settings", () => {
  it("takes a user's start settings from the session: the value before the first change", () => {
    const change = records.find((r) => r.event === "settings_changed")!;
    expect(settingsFromEvents(records)[String(change.user_id)]).toMatchObject({
      theme: change.event_data!.theme_before,
    });
  });

  it("prefers the session's settings over those passed in, and uses those passed in for the rest", () => {
    const change = records.find((r) => r.event === "settings_changed")!;
    const id = String(change.user_id);
    const found = settingsForSession(records, { [id]: { theme: themeA, voice_id: "Puck" } });
    expect(found[id]).toEqual({ theme: change.event_data!.theme_before, voice_id: "Leda" });

    const quiet = [
      event(
        { event: "screen_viewed", user_id: "9", state_before: { screen: "login" }, state_after: { screen: "login" } },
        1,
      ),
    ];
    expect(settingsForSession(quiet, { "9": { theme: themeA, voice_id: "Puck" } })["9"]).toEqual({
      theme: themeA,
      voice_id: "Puck",
    });
    expect(settingsForSession(quiet)["9"]).toEqual({});
  });

  it("needs the settings of a user only when the session does not show them all", () => {
    const change = records.find((r) => r.event === "settings_changed")!;
    expect(usersNeedingSettings(records)).not.toContain(String(change.user_id));
    const quiet = [event({ event: "screen_viewed", user_id: "9", state_after: { screen: "login" } }, 1)];
    expect(usersNeedingSettings(quiet)).toEqual(["9"]);
  });

  it("starts in the first user's theme, switches at another user's login, and keeps changes for the next login", () => {
    const sessionEvents = [
      event({ event: "app_opened", user_id: null, state_after: { screen: "login" } }, 1),
      event({ event: "user_logged_in", emitter: "server", user_id: "1" }, 2),
      event(
        {
          event: "settings_changed",
          emitter: "server",
          user_id: "1",
          event_data: { theme_before: themeA, theme_after: themeC },
        },
        3,
      ),
      event({ event: "user_logged_out", emitter: "server", user_id: "1" }, 4),
      event({ event: "user_logged_in", emitter: "server", user_id: "2" }, 5),
      event({ event: "user_logged_out", emitter: "server", user_id: "2" }, 6),
      event({ event: "user_logged_in", emitter: "server", user_id: "1" }, 7),
    ];
    const settings = { "1": { theme: themeA }, "2": { theme: themeB } };
    const initial = initialState(defaultTheme);
    expect(startOf(sessionEvents, initial, settings).themeId).toBe(themeA);
    const themes = statesOf(sessionEvents, initial, settings).map((s) => s.themeId);
    expect(themes).toEqual([themeA, themeA, themeC, themeC, themeB, themeB, themeC]);
  });

  it("stays in the default theme when nothing says otherwise", () => {
    const anonymous = [event({ event: "app_opened", user_id: null, state_after: { screen: "login" } }, 1)];
    expect(statesOf(anonymous, initialState(defaultTheme), {})[0].themeId).toBe(defaultTheme);
  });
});

describe("replay settings and user ids", () => {
  it("takes a user id that names an object property as an ordinary id", () => {
    const id = "__proto__";
    const session = [event({ event: "settings_changed", user_id: id, event_data: { theme_before: themeA } }, 1)];
    const found = settingsFromEvents(session);
    expect(Object.hasOwn(found, id)).toBe(true);
    expect(found[id]).toEqual({ theme: themeA });
    expect(({} as Record<string, unknown>).theme).toBeUndefined();
    const passed = JSON.parse(`{"${id}": {"voice_id": "v1"}}`) as Record<string, { voice_id: string }>;
    expect(settingsForSession(session, passed)[id]).toEqual({ theme: themeA, voice_id: "v1" });
  });
});

describe("replay settings kept through a session", () => {
  it("keeps a change for a user id that names an object property, and changes no other object", () => {
    const id = "__proto__";
    const session = [
      event({ event: "settings_changed", user_id: id, event_data: { theme_before: themeA, theme_after: themeB } }, 1),
      event({ event: "user_logged_out", user_id: id }, 2),
      event({ event: "screen_viewed", user_id: "2" }, 3),
      event({ event: "screen_viewed", user_id: id }, 4),
    ];
    const states = statesOf(session, initialState(defaultTheme), {});
    expect(({} as Record<string, unknown>).theme).toBeUndefined();
    expect(states.at(-1)!.themeId).toBe(themeB);
  });
});

describe("replay settings across users", () => {
  it("shows a user whose theme is unknown in the default theme, not the previous user's", () => {
    const session = [
      event({ event: "screen_viewed", user_id: "1" }, 1),
      event({ event: "user_logged_out", user_id: "1" }, 2),
      event({ event: "screen_viewed", user_id: "2" }, 3),
    ];
    const states = statesOf(session, initialState(defaultTheme), { "1": { theme: themeA } });
    expect(states.map((s) => s.themeId)).toEqual([themeA, themeA, defaultTheme]);
  });
});
