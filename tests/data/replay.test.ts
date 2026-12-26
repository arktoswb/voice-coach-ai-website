import { describe, expect, it } from "vitest";
import { EMPTY_CREATE, initialState, reduce, type AppState, type ScreenState } from "../../src/app/state";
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
    const draft = { ...EMPTY_CREATE, prompt: examples[0].prompt };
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
    expect(shownAfter(...ask("t_1"), view(box("t_1"), log), view(log, box()))).toEqual(EMPTY_CREATE);
  });

  it("keeps the box as it was under settings", () => {
    const failed = record({ event: "client_error", state_before: box(), event_data: { error_message: "No." } });
    const settings = { screen: "settings" };
    const picked = ask("t_1")[0];
    expect(shownAfter(picked, failed, view(box(), settings), view(settings, box()))).toMatchObject({ error: "No." });
  });
});
