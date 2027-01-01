import { describe, expect, it } from "vitest";
import { EMPTY_REQUEST, initialState, reduce, type AppState, type ScreenState } from "../../src/app/state";
import { replayData } from "../../src/data/replay";
import { applyRecord, statesOf } from "../../src/replay/fold";
import type { EventRecord } from "../../src/replay/records";
import { artifact, examples } from "../app/service";

const at = (screen: ScreenState, userId = "1"): AppState => ({ ...initialState("black"), userId, screen });
const passed = { artifacts: { "1": [artifact(7, "Yoga"), artifact(5, "Twister")] } };

describe("replay data", () => {
  it("gives the user of the moment their own data", () => {
    expect(replayData(passed, at({ screen: "artifact_list" })).get("artifacts")).toEqual({
      status: "ready",
      value: passed.artifacts["1"],
    });
    expect(replayData(passed, at({ screen: "artifact_list" }, "2")).get("artifacts").status).toBe("missing");
    expect(replayData(passed, at({ screen: "artifact_list" }, "constructor")).get("artifacts").status).toBe("missing");
  });

  it("shows a list as empty only when the session did", () => {
    const list = (count: number, artifacts = passed) =>
      replayData(artifacts, at({ screen: "artifact_list", artifact_count: count })).get("artifacts");
    expect(list(0)).toEqual({ status: "ready", value: [] });
    expect(list(2, { artifacts: { "1": [] } }).status).toBe("missing");
  });

  it("shows an open artifact with the settings the session recorded, also under settings", () => {
    const open = at({ screen: "artifact", artifact_id: "7", shuffle: true, repeat: false });
    const under = reduce(open, { type: "navigate", screen: { screen: "settings" } });
    for (const state of [open, under]) {
      const loaded = replayData(passed, state).get("artifacts");
      const playlists = loaded.status === "ready" && loaded.value.map((a) => a.document.playlist);
      expect(playlists).toEqual([
        { shuffle: true, random: false, repeat: false },
        passed.artifacts["1"][1].document.playlist,
      ]);
    }
  });
});

describe("replay of the create box", () => {
  const record = (fields: Partial<EventRecord> & { event: string }): EventRecord => ({
    event_id: "e",
    emitter: "website",
    time_server: "2026-12-07T09:00:00Z",
    user_id: "1",
    ...fields,
  });
  const create = { screen: "create", task_id: "t_1" };

  it("shows the request, and an error in the box rather than a toast", () => {
    let state = at({ screen: "artifact_list", artifact_count: 0 });
    state = applyRecord(state, record({ event: "example_prompt_picked", state_after: { screen: "create" } }), 0);
    const asked = { task_id: "t_1", prompt: examples[0].prompt };
    state = applyRecord(state, record({ event: "create_requested", emitter: "server", event_data: asked }), 1);
    expect(state.create).toMatchObject({ prompt: examples[0].prompt, status: "waiting" });
    const failed = { error_code: "x", error_message: "It failed." };
    state = applyRecord(state, record({ event: "client_error", state_before: create, event_data: failed }), 2);
    expect(state.create).toMatchObject({ prompt: examples[0].prompt, status: "failed", error: "It failed." });
    expect(state.toast).toBeNull();
  });

  const list = { screen: "artifact_list", artifact_count: 0 };
  const log = { screen: "session_log" };
  const box = (id?: string) => ({ screen: "create", ...(id ? { task_id: id } : {}) });
  const view = (state_before: ScreenState, state_after: ScreenState) =>
    record({ event: "screen_viewed", state_before, state_after });
  /** Picking an example, and the request it sends. */
  const ask = (id: string) => [
    record({ event: "example_prompt_picked", state_before: list, state_after: box() }),
    record({ event: "create_requested", emitter: "server", event_data: { task_id: id, prompt: `prompt of ${id}` } }),
  ];
  const shownAfter = (...records: EventRecord[]) => statesOf(records, at(list)).at(-1)!.create;

  it("shows a picked example before it is sent, also after a look elsewhere", () => {
    const picked = record({
      event: "example_prompt_picked",
      state_before: list,
      state_after: box(),
      event_data: { example_prompt_id: examples[0].id, prompt: examples[0].prompt },
    });
    const draft = { ...EMPTY_REQUEST, prompt: examples[0].prompt };
    expect(shownAfter(picked)).toEqual(draft);
    expect(shownAfter(picked, view(box(), log), view(log, box()))).toEqual(draft);
  });

  it("keeps the request while the user is elsewhere", () => {
    const back = shownAfter(...ask("t_1"), view(box("t_1"), log), view(log, box("t_1")));
    expect(back).toMatchObject({ taskId: "t_1", prompt: "prompt of t_1", status: "waiting" });
  });

  it("shows the request the screen recorded, not the last one sent", () => {
    const both = [...ask("t_1"), view(box("t_1"), list), ...ask("t_2")];
    expect(shownAfter(...both, view(box("t_2"), list), view(list, box("t_1")))).toMatchObject({
      taskId: "t_1",
      prompt: "prompt of t_1",
    });
    // Also from one request straight to the other, which is no move between screens.
    const error = record({ event: "client_error", state_before: box("t_1"), event_data: { error_message: "No." } });
    expect(shownAfter(...both, error)).toMatchObject({ prompt: "prompt of t_1", status: "failed", error: "No." });
  });

  it("shows an empty box where the screen recorded no request", () => {
    expect(shownAfter(...ask("t_1"), view(box("t_1"), log), view(log, box()))).toEqual(EMPTY_REQUEST);
  });

  it("keeps the box as it was under settings", () => {
    const failed = record({ event: "client_error", state_before: box(), event_data: { error_message: "No." } });
    const settings = { screen: "settings" };
    const picked = ask("t_1")[0];
    expect(shownAfter(picked, failed, view(box(), settings), view(settings, box()))).toMatchObject({ error: "No." });
  });
});

describe("replay of a remake, the AI switch and the forms", () => {
  const record = (event: string, fields: Partial<EventRecord> = {}): EventRecord => ({
    event_id: "e",
    event,
    emitter: "website",
    time_server: "2026-12-07T09:00:00Z",
    user_id: "1",
    ...fields,
  });
  const page = (fields = {}) => ({ screen: "artifact", artifact_id: "7", ai_can_read: true, ...fields });
  const waiting = page({ remake_task_id: "t_1" });
  const asked = record("remake_requested", {
    emitter: "server",
    event_data: { artifact_id: "7", task_id: "t_1", prompt: "Shorter" },
  });
  const played = (...records: EventRecord[]) => statesOf(records, initialState("black"));
  const remakes = (states: AppState[]) => states.map((state) => state.remakes.get("7")?.status);

  it("shows the request while it runs, also from another page and back, until it is done", () => {
    const list = { screen: "artifact_list" };
    const states = played(
      record("screen_viewed", { state_before: list, state_after: page() }),
      asked,
      record("screen_viewed", { state_before: waiting, state_after: list }),
      record("screen_viewed", { state_before: list, state_after: waiting }),
      record("remake_shown", {
        state_before: waiting,
        state_after: page(),
        event_data: { artifact_id: "7", saved_as: "replaced" },
      }),
    );
    expect(remakes(states)).toEqual([undefined, "waiting", "waiting", "waiting", undefined]);
    expect(states[3].remakes.get("7")?.prompt).toBe("Shorter");
  });

  it("shows a failed remake in its box, and another error on the page as a toast", () => {
    const failed = (data = {}) =>
      record("client_error", { state_before: waiting, event_data: { error_message: "No.", ...data } });
    const [, box, toast] = played(asked, failed({ ai_request: "remake" }), failed());
    expect(box.remakes.get("7")).toMatchObject({ prompt: "Shorter", status: "failed", error: "No." });
    expect(box.toast).toBeNull();
    expect(toast.toast?.message).toBe("No.");
  });

  it.each<ScreenState>([
    { screen: "artifact_list" },
    { screen: "create" },
    { screen: "settings" },
    { screen: "artifact", artifact_id: "5" },
  ])("shows a remake that failed while the user was at $screen as a toast, and in its box on coming back", (other) => {
    const states = played(
      asked,
      record("screen_viewed", { state_before: waiting, state_after: other }),
      record("client_error", {
        state_before: other,
        event_data: { error_message: "No.", ai_request: "remake", artifact_id: "7", task_id: "t_1" },
      }),
      record("screen_viewed", { state_before: other, state_after: waiting }),
    );
    expect(states[2].toast?.message).toBe("No.");
    expect(states[2].create).toEqual(EMPTY_REQUEST);
    expect(states[2].remakes.has("5")).toBe(false);
    expect(states[3].remakes.get("7")).toEqual({ prompt: "Shorter", taskId: "t_1", status: "failed", error: "No." });
  });

  it("shows a create request that failed elsewhere in its box on coming back", () => {
    const list = { screen: "artifact_list" };
    const create = { screen: "create", task_id: "t_2" };
    const states = played(
      record("create_requested", { emitter: "server", event_data: { task_id: "t_2", prompt: "Yoga" } }),
      record("screen_viewed", { state_before: create, state_after: list }),
      record("client_error", {
        state_before: list,
        event_data: { error_message: "No.", ai_request: "create", task_id: "t_2" },
      }),
      record("screen_viewed", { state_before: list, state_after: create }),
    );
    expect(states[2].toast?.message).toBe("No.");
    expect(states[3].create).toEqual({ prompt: "Yoga", taskId: "t_2", status: "failed", error: "No." });
  });

  it("turns the AI switch when the service saved it", () => {
    const [, state] = played(
      record("screen_viewed", { state_before: page(), state_after: page() }),
      record("artifact_ai_access_changed", { event_data: { artifact_id: "7", ai_can_read: false } }),
    );
    expect(state.screen.ai_can_read).toBe(false);
  });

  it("shows the AI access in the list as it was at each moment, not as it is now", () => {
    const list = { screen: "artifact_list", artifact_count: 2 };
    const states = played(
      record("screen_viewed", { state_before: list, state_after: list }),
      record("artifact_ai_access_changed", { event_data: { artifact_id: 7, ai_can_read: false } }),
      record("artifact_ai_access_changed", { event_data: { artifact_id: 7, ai_can_read: true } }),
      record("screen_viewed", { state_before: list, state_after: page({ artifact_id: "5", ai_can_read: false }) }),
      record("screen_viewed", { state_before: page({ artifact_id: "5", ai_can_read: false }), state_after: list }),
    );
    const shown = states.map((state) => {
      const artifacts = replayData(passed, { ...state, userId: "1" }).get("artifacts");
      return artifacts.status === "ready" && artifacts.value.map(({ document }) => document.ai_can_read);
    });
    expect(shown).toEqual([
      [true, false],
      [false, false],
      [true, false],
      [true, false],
      [true, false],
    ]);
  });

  describe.each(["create_manual", "feature_request", "contact_message"] as const)("an error of the %s form", (form) => {
    const at = { screen: form };
    const errorOf = (state: AppState) => (form === "create_manual" ? state.manual : state.feedback[form]).error;
    const error = (before: ScreenState, data = {}) =>
      record("client_error", { state_before: before, event_data: { error_message: "No.", ...data } });

    it("shows in the form, until what it asked for is done", () => {
      const done =
        form === "create_manual"
          ? record("artifact_created", { event_data: { artifact_id: "8", origin: "manual" } })
          : record(`${form}_submitted`, { event_data: { message: "Hello" } });
      const [failed, after] = played(error(at, { form }), done);
      expect(errorOf(failed)).toBe("No.");
      expect(failed.toast).toBeNull();
      expect(errorOf(after)).toBeNull();
    });

    it("shows as a toast too when the user was elsewhere, and in the form on coming back", () => {
      const states = played(
        error(page(), { form }),
        record("screen_viewed", { state_before: page(), state_after: at }),
      );
      expect(states[0].toast?.message).toBe("No.");
      expect(errorOf(states[1])).toBe("No.");
    });

    it("is not any other error on its screen", () => {
      const [state] = played(error(at));
      expect(state.toast?.message).toBe("No.");
      expect(errorOf(state)).toBeNull();
    });
  });

  it("takes an artifact's id as a number too, as it takes a screen's", () => {
    const states = played(
      record("screen_viewed", { state_before: page(), state_after: page({ artifact_id: 7 }) }),
      record("remake_requested", { event_data: { artifact_id: 7, task_id: "t_1", prompt: "Shorter" } }),
      record("artifact_ai_access_changed", { event_data: { artifact_id: 7, ai_can_read: false } }),
    );
    expect(states[1].remakes.get("7")?.status).toBe("waiting");
    expect(states[2].screen.ai_can_read).toBe(false);
  });

  it("shows a form as sent, and empty when it is opened again", () => {
    const form = { screen: "contact_message" };
    const states = played(
      record("screen_viewed", { state_before: page(), state_after: form }),
      record("contact_message_submitted", { event_data: { message: "Hello" } }),
      record("screen_viewed", { state_before: form, state_after: page() }),
      record("screen_viewed", { state_before: page(), state_after: form }),
    );
    expect(states.map((state) => state.feedback.contact_message.status)).toEqual(["draft", "sent", "sent", "draft"]);
  });

  it.each(["user_logged_out", "user_deleted"])("ends the login and forgets what was asked for on %s", (event) => {
    const [before, after] = played(asked, record(event, { emitter: "server" }));
    expect(before).toMatchObject({ userId: "1" });
    expect(before.remakes.size).toBe(1);
    expect(after).toMatchObject({ userId: null });
    expect(after.remakes.size).toBe(0);
  });
});
