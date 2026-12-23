import { describe, expect, it } from "vitest";
import { initialState, reduce, type AppState, type ScreenState } from "../../src/app/state";
import { replayData } from "../../src/data/replay";
import { applyRecord } from "../../src/replay/fold";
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
});
