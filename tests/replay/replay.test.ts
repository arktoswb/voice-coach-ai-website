import { describe, expect, it } from "vitest";
import { initialState, type ScreenState } from "../../src/app/state";
import { config, PLAYER_ISSUES } from "../../src/core/config";
import { statesOf } from "../../src/replay/fold";
import { dataMissing, dataNeeded, parseReplayInput } from "../../src/replay/input";
import { buildTimeline, indexAt, parseRecords, type EventRecord } from "../../src/replay/records";
import session from "../fixtures/session.json";
import { artifact } from "../app/service";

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

  it("keeps the player's problems while settings are over it, until the player closes", () => {
    const started = timeline.records.find((r) => r.event === "player_started")!;
    const [issue] = PLAYER_ISSUES;
    const player = started.state_after!;
    const settings = { screen: "settings" };
    const artifact = { screen: "artifact", artifact_id: player.artifact_id };
    const viewed = (state_before: ScreenState, state_after: ScreenState) => ({
      ...started,
      event: "screen_viewed",
      state_before,
      state_after,
      event_data: {},
    });
    const played = statesOf(
      [
        started,
        { ...started, event: "player_issue", state_before: player, state_after: undefined, event_data: { issue } },
        viewed(player as ScreenState, settings),
        viewed(settings, player as ScreenState),
        viewed(player as ScreenState, settings),
        viewed(settings, artifact as ScreenState),
      ],
      initialState("black"),
    );
    expect(played.map((state) => state.player.issues)).toEqual([[], [issue], [issue], [issue], [issue], []]);
  });
});

describe("replay of the player's problems", () => {
  it("shows each until it is over", () => {
    const started = parseRecords(session).find((r) => r.event === "player_started")!;
    const [first, second] = PLAYER_ISSUES;
    const about = (event: string, issue: string) => ({
      ...started,
      event,
      state_before: started.state_after,
      state_after: undefined,
      event_data: { issue },
    });
    const played = statesOf(
      [
        started,
        about("player_issue", first),
        about("player_issue", second),
        about("player_issue_resolved", first),
        about("player_issue_resolved", second),
        about("player_issue", second),
      ],
      initialState("black"),
    );
    expect(played.map((state) => state.player.issues)).toEqual([[], [first], [first, second], [second], [], [second]]);
  });
});

describe("replay of what the player heard", () => {
  it("shows the words the user saw, not all that was heard", () => {
    const started = parseRecords(session).find((r) => r.event === "player_started")!;
    const talk = {
      ...started,
      event: "voice_command_unmatched",
      state_before: started.state_after,
      state_after: undefined,
      event_data: { heard_text: "a long sentence and its end", heard_shown: "its end" },
    };
    const [, played] = statesOf([started, talk], initialState("black"));
    expect(played.player.heard).toEqual({ text: "its end", command: null });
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
    const nothing = { users: [], artifacts: [], session_log: [], media: [], content: [] };
    expect(dataNeeded(records)).toEqual({ ...nothing, users: ["7"] });
    expect(dataMissing({ records, data: {} })).toEqual({ ...nothing, users: ["7"] });
    expect(dataMissing({ records, data: { users: { "7": {} } } })).toEqual(nothing);
  });

  it("asks for the images the player showed, and misses those on the steps of an opened artifact", () => {
    const at = (state_after: EventRecord["state_after"]) => ({
      ...parseRecords(session)[0],
      user_id: "7",
      state_after,
    });
    const records = [
      at({ screen: "player", artifact_id: "3", step_text: "a", step_media_id: "m_1", step_media_kind: "image" }),
      at({ screen: "artifact", artifact_id: "3" }),
    ];
    expect(dataNeeded(records).media).toEqual(["m_1"]);
    const withImage = (id: number, media: string) => {
      const one = artifact(id, "Yoga");
      one.document.steps[0].media = { id: media, kind: "video" };
      return one;
    };
    const data = { artifacts: { "7": [withImage(3, "m_2"), withImage(4, "m_3")] } };
    expect(dataMissing({ records, data }).media).toEqual(["m_1", "m_2"]);
    const media = { m_1: "data:image/webp;base64,AA", m_2: "data:video/mp4;base64,AA" };
    expect(dataMissing({ records, data: { ...data, media } }).media).toEqual([]);
    expect(() => parseReplayInput({ records: session, data: { media: { m_1: "http://x/m_1" } } })).toThrow(/data URL/);
  });

  it("asks for the voices when the app was wide enough to show the settings next to its screen", () => {
    const { settings_panel_min_width: wide } = config["system/shell.json"];
    const needed = (screen_width: number | undefined, user_id: string | null = "7") =>
      dataNeeded([
        {
          ...parseRecords(session)[0],
          user_id,
          state_before: null,
          state_after: { screen: "session_done" },
          client_system: { screen_width },
        },
      ]).content;
    expect(needed(wide)).toEqual(["voices"]);
    expect(needed(wide - 1)).toEqual([]);
    expect(needed(undefined)).toEqual([]);
    expect(needed(wide, null)).toEqual([]);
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
    const create = [at({ screen: "create" })];
    expect(dataNeeded(create)).toMatchObject({ content: ["example_prompts"] });
    expect(dataNeeded(unknown)).toMatchObject({ artifacts: ["7"], content: ["example_prompts"] });
  });
});
