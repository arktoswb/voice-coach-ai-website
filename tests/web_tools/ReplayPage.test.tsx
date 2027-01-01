import { readFileSync } from "node:fs";
import { join } from "node:path";
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config } from "../../src/core/config";
import { text } from "../../src/core/text";
import { ReplayPage } from "../../web_tools/replay/ReplayPage";
import { allThemes } from "../../src/theme/themes";
import { dataNeeded } from "../../src/replay/input";
import { parseRecords } from "../../src/replay/records";
import { artifact } from "../app/service";
import session from "../fixtures/session.json";

const replay = config["web_tools/replay.json"];
const dashboard = replay.message_origins[0];
const anna = { id: 1, name: "Anna" };
// The artifact the fixture's session opens.
const yoga = artifact(7, "Yoga");

/** A message to the page as the analytics dashboard would post it; returns the dashboard's inbox. */
function post(input: unknown, origin = dashboard) {
  const source = { postMessage: vi.fn() };
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        origin,
        data: { type: replay.messages.load, input },
        source: source as unknown as Window,
      }),
    );
  });
  return source.postMessage;
}

const quiet = session.filter(
  (r) =>
    r.event !== "settings_changed" && r.state_after?.screen !== "settings" && r.state_before?.screen !== "settings",
);

beforeEach(() => {
  // jsdom has no layout, so no scrolling.
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}")),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("replay page", () => {
  it("plays a session the dashboard posts, and jumps to an event", async () => {
    const { container } = render(<ReplayPage />);
    post({ records: session, data: {} });
    const events = await screen.findAllByRole("button", { name: /player_started/ });
    const app = container.querySelector(".app")!;
    expect(app.hasAttribute("inert")).toBe(true);
    // The fixture was recorded on a desktop, so it plays in a desktop-sized frame.
    expect(container.querySelector(".replay-device--desktop")).toBeTruthy();

    fireEvent.click(events[0]);
    // This record holds only the step's index, and no artifact was passed in to read it from.
    expect(screen.getByText(text("placeholder.title", { screen: "player" }))).toBeTruthy();

    // The ones after it hold the step as the user saw it, and the word heard.
    const command = session.find((r) => r.event === "player_command")!;
    fireEvent.click(screen.getByRole("button", { name: /player_command/ }));
    expect(screen.getByText(String(command.state_after!.step_text))).toBeTruthy();
    expect(screen.getByText(String(command.event_data!.heard_shown))).toBeTruthy();

    const saved = session.find((r) => r.event === "settings_changed")!.event_data as { theme_after: string };
    expect(app.className).toContain(`theme-${saved.theme_after}`);
  });

  it("answers what data the records need, and plays in the user's settings once they come", async () => {
    const theme = allThemes.find((t) => t.id !== config["content/themes.json"].default)!.id;
    const { container } = render(<ReplayPage />);

    const inbox = post(quiet);
    expect(inbox).toHaveBeenCalledWith(
      { type: replay.messages.needs, needs: dataNeeded(parseRecords(quiet)) },
      dashboard,
    );
    await screen.findAllByRole("button", { name: /app_opened/ });
    expect(screen.getByText(new RegExp(text("replay.missing_user", { user_id: "1" })))).toBeTruthy();

    const data = { users: { "1": { theme } }, artifacts: { "1": [yoga] }, content: { login_users: [anna] } };
    post({ records: quiet, data });
    expect(container.querySelector(".app")!.className).toContain(`theme-${theme}`);
    expect(container.querySelector(".replay-missing")).toBeNull();
  });

  it.each([
    ["the same time, written as the change feed does", "2026-12-08T09:15:02.481000+00:00", false],
    ["another time", "2026-12-09T09:15:02Z", true],
  ])("says when the open artifact changed since: %s", async (_name, updated_at, changed) => {
    const seen = {
      screen: "artifact",
      artifact_id: "7",
      artifact_title: "Old title",
      artifact_updated_at: yoga.updated_at!,
    };
    const records = [{ ...session[0], user_id: "1", state_after: seen }];
    render(<ReplayPage />);
    post({ records, data: { artifacts: { "1": [{ ...yoga, updated_at }] } } });
    expect(await screen.findByRole("heading", { name: "Old title" })).toBeTruthy();
    expect(screen.queryByText(text("replay.artifact_changed")) !== null).toBe(changed);

    post({ records, data: { artifacts: { "1": [] } } });
    expect(screen.getByText(text("replay.artifact_not_passed", { title: "Old title" }))).toBeTruthy();
  });

  it("says it is ready once per allowed origin, to the window that opened it", () => {
    const opener = { postMessage: vi.fn() };
    vi.stubGlobal("opener", opener);
    // The page runs in StrictMode, which runs each effect twice.
    render(<ReplayPage />, { wrapper: StrictMode });
    expect(opener.postMessage.mock.calls).toEqual(
      replay.message_origins.map((origin) => [{ type: replay.messages.ready }, origin]),
    );
  });

  it("ignores messages from other origins", () => {
    render(<ReplayPage />);
    const inbox = post(session, "http://elsewhere.test");
    expect(inbox).not.toHaveBeenCalled();
    expect(screen.getByText(text("replay.empty"))).toBeTruthy();
  });

  it("plays a phone session in a phone frame, and one with no device type as desktop", async () => {
    const { container } = render(<ReplayPage />);
    post(session.map((r) => ({ ...r, client_system: { client: "website", device_type: "phone" } })));
    await screen.findAllByRole("button", { name: /app_opened/ });
    expect(container.querySelector(".replay-device--phone")).toBeTruthy();

    post(session.map((r) => ({ ...r, client_system: { client: "website" } })));
    expect(container.querySelector(".replay-device--desktop")).toBeTruthy();
  });

  it("plays in the size each event recorded", async () => {
    const { container } = render(<ReplayPage />);
    const wide = { client: "website", device_type: "desktop", screen_width: 1512, screen_height: 982 };
    const resized = { ...wide, screen_width: 900, screen_height: 700 };
    const last = session.length - 1;
    post(session.map((r, i) => ({ ...r, client_system: i === last ? resized : wide })));
    await screen.findAllByRole("button", { name: /app_opened/ });
    const frame = () => {
      const style = container.querySelector<HTMLElement>(".replay-device-screen")!.style;
      return [style.width, style.height];
    };
    expect(frame()).toEqual(["1512px", "982px"]);

    const events = container.querySelectorAll<HTMLButtonElement>(".replay-event");
    fireEvent.click(events[events.length - 1]);
    expect(frame()).toEqual(["900px", "700px"]);
  });

  it("shows a screen whose name is an object property as a placeholder", async () => {
    const { container } = render(<ReplayPage />);
    const name = "constructor";
    post(session.map((r) => ({ ...r, state_before: null, state_after: { screen: name } })));
    await screen.findAllByRole("button", { name: /app_opened/ });
    const events = container.querySelectorAll<HTMLButtonElement>(".replay-event");
    fireEvent.click(events[events.length - 1]);
    expect(screen.getByText(text("placeholder.title", { screen: name }))).toBeTruthy();
  });

  it.each([
    ["no records", []],
    ["no record with a time", session.map((r) => ({ ...r, time_user: null, time_server: "not a time" }))],
  ])("shows an error, not a player, for a session with %s", (_name, records) => {
    const { container } = render(<ReplayPage />);
    const answer = post({ records });
    expect(container.querySelector(".replay-error")).toBeTruthy();
    expect(screen.queryByRole("button", { name: text("replay.previous_event") })).toBeNull();
    expect(answer).not.toHaveBeenCalled();
  });

  it("builds the event list again only when the current event changes", () => {
    const at = (ms: number) => new Date(Date.parse(session[0].time_server) + ms).toISOString();
    const marked = { marker: "row" };
    const step = Math.min(1000, replay.max_gap_ms);
    const { container } = render(<ReplayPage />);
    post(session.slice(0, 2).map((r, i) => ({ ...r, time_user: null, time_server: at(i * step), event_data: marked })));
    const scrub = container.querySelector(".replay-scrub")!;
    // Each row reads its record's event_data when it is built.
    const entries = vi.spyOn(Object, "entries");
    const rowsBuilt = () => entries.mock.calls.filter(([o]) => (o as { marker?: string })?.marker === "row").length;
    try {
      fireEvent.change(scrub, { target: { value: String(step / 2) } });
      fireEvent.change(scrub, { target: { value: String(step / 2 + 1) } });
      expect(rowsBuilt()).toBe(0);
      fireEvent.change(scrub, { target: { value: String(step) } });
      expect(rowsBuilt()).toBeGreaterThan(0);
      expect(container.querySelectorAll(".replay-event")[1].className).toContain("replay-event--current");
    } finally {
      entries.mockRestore();
    }
  });

  it("lets the keyboard reach the file input", () => {
    const style = document.createElement("style");
    // Tests run from the repo root.
    style.textContent = readFileSync(join(process.cwd(), "web_tools", "replay", "replay.css"), "utf8");
    document.head.append(style);
    try {
      render(<ReplayPage />);
      const shown = getComputedStyle(screen.getByLabelText(text("replay.open_file")));
      expect(shown.display).not.toBe("none");
      expect(shown.visibility).not.toBe("hidden");
    } finally {
      style.remove();
    }
  });

  it("opens a session file", async () => {
    const { container } = render(<ReplayPage />);
    const json = JSON.stringify({ records: session });
    // jsdom's File cannot read itself.
    const file = Object.assign(new File([json], "session.json"), { text: async () => json });
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
    expect(await screen.findAllByRole("button", { name: /app_opened/ })).not.toHaveLength(0);
  });

  it("calls no service", async () => {
    render(<ReplayPage />);
    post(session);
    await screen.findAllByRole("button", { name: /app_opened/ });
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText(text("replay.data_not_passed"))).toBeTruthy();
  });

  it("shows the artifacts passed in, on the list and open", async () => {
    render(<ReplayPage />);
    post({ records: session, data: { artifacts: { "1": [yoga] } } });
    const views = await screen.findAllByRole("button", { name: /screen_viewed/ });
    fireEvent.click(views[0]);
    expect(screen.getByText(yoga.document.title)).toBeTruthy();
    // A player that recorded no text of its step shows the artifact's.
    fireEvent.click(screen.getByRole("button", { name: /player_started/ }));
    expect(screen.getByText(yoga.document.steps[0].text)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /player_finished/ }));
    expect(screen.getByText(yoga.document.steps[0].text)).toBeTruthy();
  });
});
