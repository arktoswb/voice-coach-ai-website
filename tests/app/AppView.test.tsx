import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppContext, replayActions } from "../../src/app/AppContext";
import { AppView } from "../../src/app/AppView";
import { initialState, reduce } from "../../src/app/state";
import { config } from "../../src/core/config";
import { replayApi } from "../../src/core/api";
import { replayData } from "../../src/data/replay";
import { text } from "../../src/core/text";
import { replayTelemetry } from "../../src/telemetry/telemetry";

afterEach(cleanup);

describe("app view", () => {
  it("keeps the screen Settings was opened from under it, also one this version does not draw", () => {
    const under = { screen: "not_built_yet", artifact_count: 3 };
    let state = reduce(initialState(config["content/themes.json"].default), { type: "navigate", screen: under });
    state = reduce(state, { type: "navigate", screen: { screen: "settings", theme: state.themeId } });
    const { container } = render(
      <AppContext.Provider
        value={{
          mode: "replay",
          state,
          actions: replayActions,
          data: replayData({}, state),
          api: replayApi,
          telemetry: replayTelemetry,
        }}
      >
        <AppView />
      </AppContext.Provider>,
    );
    const shown = container.querySelector(".screen")!;
    expect(shown.textContent).toContain(text("placeholder.title", { screen: under.screen }));
    expect(shown.textContent).toContain("artifact_count");
    expect(shown.textContent).not.toContain(text("placeholder.title", { screen: "settings" }));
  });
});
