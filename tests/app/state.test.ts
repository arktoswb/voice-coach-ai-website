import { describe, expect, it } from "vitest";
import { initialState, reduce, START_SCREEN } from "../../src/app/state";

describe("app state", () => {
  it("returns from a full screen to where it was opened", () => {
    let state = initialState("black");
    state = reduce(state, { type: "navigate", screen: { screen: "artifact_list", artifact_count: 2 } });
    state = reduce(state, { type: "overlay", overlay: "user_menu" });
    state = reduce(state, { type: "navigate", screen: { screen: "settings", theme: "black" } });
    expect(state.overlay).toBeNull();
    expect(state.previousScreen).toEqual({ screen: "artifact_list", artifact_count: 2 });
    state = reduce(state, { type: "back" });
    expect(state.screen).toEqual({ screen: "artifact_list", artifact_count: 2 });
    expect(state.previousScreen).toBeNull();
  });

  it("forgets the return screen when a full screen is left by navigating", () => {
    let state = reduce(initialState("black"), { type: "navigate", screen: { screen: "settings" } });
    expect(state.previousScreen).toEqual(START_SCREEN);
    state = reduce(state, { type: "navigate", screen: { screen: "player" } });
    expect(state.previousScreen).toBeNull();
  });
});

describe("theme on the settings screen", () => {
  it("is recorded in the screen's state", () => {
    let state = reduce(initialState("black"), { type: "navigate", screen: { screen: "settings", theme: "black" } });
    state = reduce(state, { type: "theme", themeId: "ocean" });
    expect(state.screen).toEqual({ screen: "settings", theme: "ocean" });
  });
});
