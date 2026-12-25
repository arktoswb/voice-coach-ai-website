import { describe, expect, it } from "vitest";
import { initialState } from "../../src/app/state";
import { config } from "../../src/core/config";
import { statesOf } from "../../src/replay/fold";
import { dataMissing, dataNeeded, parseReplayInput } from "../../src/replay/input";
import { buildTimeline, indexAt, parseRecords, type EventRecord } from "../../src/replay/records";
import session from "../fixtures/session.json";

const maxGap = config["web_tools/replay.json"].max_gap_ms;

describe("replay timeline", () => {
  it("orders records by the user's clock and shortens long gaps", () => {
    const records = parseRecords([...session].reverse());
    const timeline = buildTimeline(records, maxGap);
    expect(timeline.records.map((r) => r.event_id)).toEqual(session.map((r) => r.event_id));
    for (let i = 1; i < timeline.positions.length; i++) {
      const gap = timeline.positions[i] - timeline.positions[i - 1];
      expect(gap).toBe(Math.max(1, Math.min(timeline.times[i] - timeline.times[i - 1], maxGap)));
    }
    expect(timeline.duration).toBe(timeline.positions.at(-1));
  });

  it("gives events at the same time their own places, so each can be picked and stepped to", () => {
    const [first, second, third] = parseRecords(session);
    const same = { time_user: first.time_user, time_server: first.time_server };
    const timeline = buildTimeline([first, { ...second, ...same }, { ...third, ...same }], maxGap);
    expect(timeline.times[0]).toBe(timeline.times[2]);
    timeline.positions.forEach((position, i) => expect(indexAt(timeline, position)).toBe(i));
  });

  it("finds the record at a position", () => {
    const timeline = buildTimeline(parseRecords(session), maxGap);
    expect(indexAt(timeline, -1)).toBe(-1);
    expect(indexAt(timeline, 0)).toBe(0);
    expect(indexAt(timeline, timeline.positions[3])).toBe(3);
    expect(indexAt(timeline, timeline.positions[3] + 0.5)).toBe(3);
    expect(indexAt(timeline, timeline.duration + 1)).toBe(session.length - 1);
  });

  it("accepts records wrapped in an object, and refuses anything else", () => {
    expect(parseRecords({ events: session })).toHaveLength(session.length);
    expect(() => parseRecords({ nothing: [] })).toThrow();
    expect(() => parseRecords([{ event: "x" }])).toThrow(/record 0/);
  });
});

describe("replay state", () => {
  const timeline = buildTimeline(parseRecords(session), maxGap);
  const states = statesOf(timeline.records, initialState("black"));
  const at = (event: string) => states[timeline.records.findIndex((r) => r.event === event)];

  it("follows the screens", () => {
    expect(states[0].screen).toEqual({ screen: "login" });
    expect(at("player_started").screen.screen).toBe("player");
    expect(states.at(-1)!.screen.screen).toBe("artifact");
  });

  it("takes the theme the server saved, and the user who logged in", () => {
    const saved = timeline.records.find((r) => r.event === "settings_changed")!;
    expect(at("settings_changed").themeId).toBe(saved.event_data!.theme_after);
    expect(at("user_logged_in").userId).toBe(
      String(timeline.records.find((r) => r.event === "user_logged_in")!.user_id),
    );
  });

  it("shows a client error as a toast", () => {
    const index = timeline.records.findIndex((r) => r.event === "client_error");
    expect(states[index].toast).toMatchObject({ id: index, kind: "error" });
  });

  it("catches up from state_before when an event is missing", () => {
    const withoutOpen = timeline.records.filter((r) => r.event !== "screen_viewed");
    const replayed = statesOf(withoutOpen, initialState("black"));
    const error = withoutOpen.findIndex((r) => r.event === "client_error");
    expect(replayed[error].screen).toEqual(withoutOpen[error].state_before);
  });
});

describe("replay input", () => {
  it("takes records alone, or records with data", () => {
    expect(parseReplayInput(session)).toEqual({ records: parseRecords(session), data: {} });
    const users = { "1": { theme: "x" } };
    expect(parseReplayInput({ records: session, data: { users } }).data.users).toEqual(users);
    expect(() => parseReplayInput({ records: session, data: { users: { "1": { theme: 3 } } } })).toThrow(/data/);
  });

  it("lists what the records need and what the data leaves out", () => {
    const anonymous = session.map((r) => ({
      ...r,
      user_id: "7",
      event: r.event === "settings_changed" ? "x" : r.event,
    }));
    const records = parseRecords(anonymous).map((r) => ({ ...r, state_before: null, state_after: null }));
    const nothing = { users: [], artifacts: [], session_log: [], content: [] };
    expect(dataNeeded(records)).toEqual({ ...nothing, users: ["7"] });
    expect(dataMissing({ records, data: {} })).toEqual({ ...nothing, users: ["7"] });
    expect(dataMissing({ records, data: { users: { "7": {} } } })).toEqual(nothing);
  });

  it("asks for the lists that screens show, and for examples unless the list had artifacts", () => {
    const at = (state_after: EventRecord["state_after"], user_id: string | null = "7") => ({
      ...parseRecords(session)[0],
      user_id,
      state_after,
    });
    const full = [at({ screen: "artifact_list", artifact_count: 2 }), at({ screen: "session_log" }, "8")];
    expect(dataNeeded(full)).toMatchObject({ artifacts: ["7"], session_log: ["8"], content: [] });
    const empty = [at({ screen: "login" }, null), at({ screen: "artifact_list", artifact_count: 0 })];
    expect(dataNeeded(empty)).toMatchObject({ artifacts: [], content: ["login_users", "example_prompts"] });
    // Not known, as when the user left before the list was read: it may show either.
    const unknown = [at({ screen: "artifact_list" })];
    expect(dataNeeded(unknown)).toMatchObject({ artifacts: ["7"], content: ["example_prompts"] });
  });
});
