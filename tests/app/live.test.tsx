import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppContext } from "../../src/app/AppContext";
import { createLive, type Live } from "../../src/app/live";
import { LiveApp } from "../../src/app/LiveApp";
import { hashOf } from "../../src/app/routes";
import { EMPTY_REQUEST } from "../../src/app/state";
import { config } from "../../src/core/config";
import { text } from "../../src/core/text";
import { ArtifactScreen } from "../../src/screens/ArtifactScreen";
import { allThemes } from "../../src/theme/themes";
import { artifact, examples, fakeService, voices, type Answer } from "./service";

let service: ReturnType<typeof fakeService>;
const speaker = { play: vi.fn(), stop: vi.fn(), unlock: vi.fn() };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
  service = fakeService();
  speaker.play.mockReset().mockImplementation(async (read: () => Promise<unknown>, onStart: () => void) => {
    await read();
    onStart();
  });
});

const stops: (() => void)[] = [];
afterEach(async () => {
  stops.splice(0).forEach((stop) => stop());
  cleanup();
  vi.useRealTimers();
  // A save under way makes its other calls to the stand-in, not to the network.
  await settled();
  vi.unstubAllGlobals();
});

function open(hash?: string): Live {
  if (hash !== undefined) history.replaceState(null, "", hash);
  const live = createLive(speaker);
  stops.push(live.start());
  return live;
}
async function openAs(userId: number, hash?: string): Promise<Live> {
  const live = open();
  await live.actions.login(userId);
  if (hash === undefined) return live;
  stops.splice(0).forEach((stop) => stop());
  return open(hash);
}
const shown = (live: Live) => live.getState().screen;
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
async function events(live: Live) {
  await live.telemetry.flush();
  return service.events;
}

describe("login", () => {
  it("logs a picked user in, in their theme, on their artifacts", async () => {
    const { container } = render(<LiveApp />);
    fireEvent.click(await screen.findByRole("button", { name: "Ben" }));
    expect(await screen.findByText(text("artifact_list.empty_title"))).toBeTruthy();
    expect(container.querySelector(".app")!.className).toContain(`theme-${allThemes[1].id}`);
    expect(location.hash).toBe("#/artifacts");
  });

  it("registers a typed name", async () => {
    render(<LiveApp />);
    fireEvent.change(await screen.findByLabelText(text("login.new_user")), { target: { value: "Cleo" } });
    fireEvent.click(screen.getByRole("button", { name: text("login.register") }));
    expect(await screen.findByText(examples[0].title)).toBeTruthy();
    expect(service.called("POST", "/users")[0].body).toEqual({ name: "Cleo" });
  });

  it("says why a name was refused, and stays", async () => {
    const live = open();
    await live.actions.register("Anna");
    expect(shown(live).screen).toBe("login");
    expect(live.getState().toast).toMatchObject({ kind: "error", message: "message of user_name_taken" });
    expect((await events(live)).at(-1)).toMatchObject({
      event: "client_error",
      event_data: { error_code: "user_name_taken" },
    });
  });

  it("says the service is not reachable, and tries again", async () => {
    service.override = ({ path }) => (path === "/users" ? "unreachable" : undefined);
    render(<LiveApp />);
    const again = await screen.findByRole("button", { name: text("common.retry") });
    service.override = () => undefined;
    fireEvent.click(again);
    expect(await screen.findByRole("button", { name: "Anna" })).toBeTruthy();
  });

  it("logs out from the menu, and keeps nothing of the user but the theme", async () => {
    const live = await openAs(2);
    live.actions.logout();
    expect(live.getState()).toMatchObject({ userId: null, voiceId: null, themeId: allThemes[1].id });
    expect(shown(live)).toEqual({ screen: "login" });
    expect(live.data.get("artifacts").status).toBe("loading");
    expect(service.called("POST", "/auth/logout")[0].token).toBe("2");
    expect(open(location.hash).getState().userId).toBeNull();
  });

  it("goes to the login when the service no longer takes the token", async () => {
    const live = await openAs(1);
    service.users = [];
    await live.data.load("session_log");
    expect(shown(live).screen).toBe("login");
    expect(live.getState().toast?.message).toBe(text("errors.login_lost"));
  });

  it("does not show one user's late answer to the next", async () => {
    const live = await openAs(1);
    let late = () => {};
    service.override = ({ path, token }) =>
      path === "/artifacts" && token === "1"
        ? new Promise((resolve) => {
            late = () => resolve({ status: 200, body: { artifacts: [artifact(99, "Private")] } });
          })
        : undefined;
    const read = live.data.load("artifacts");
    live.actions.logout();
    await live.actions.login(2);
    late();
    await read;
    expect(live.data.get("artifacts")).toEqual({ status: "ready", value: [] });
  });
});

describe("the coach player", () => {
  const start = async () => {
    const live = await openAs(1, "#/artifacts/7");
    await live.data.load("artifacts");
    live.actions.startPlayer("7");
    return live;
  };
  const last = async (live: Live, name: string) => (await events(live)).findLast((e) => e.event === name)!;

  it("plays the open artifact in the user's voice, and records its start", async () => {
    const live = await start();
    expect(shown(live)).toMatchObject({ screen: "player", artifact_id: "7", step_index: 0 });
    expect(location.hash).toBe("#/artifacts/7/play");
    expect(speaker.unlock).toHaveBeenCalled();
    await vi.waitFor(() => expect(speaker.play).toHaveBeenCalled());
    expect(service.called("POST", "/speech")[0].body).toMatchObject({ voice_id: voices[0].id });
    expect(await last(live, "player_started")).toMatchObject({ event_data: { artifact_id: "7", step_count: 2 } });
  });

  it("says in the player that this browser has no speech recognition, with working buttons", async () => {
    render(<LiveApp />);
    fireEvent.click(await screen.findByRole("button", { name: "Anna" }));
    fireEvent.click(await screen.findByRole("button", { name: text("artifact_list.open", { title: "Yoga" }) }));
    fireEvent.click(await screen.findByRole("button", { name: text("artifact.start") }));
    expect(await screen.findByText(text("player.issues.speech_recognition_unsupported"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: text("player.pause") }));
    expect(screen.getByText(text("player.paused"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: text("player.repeat_all") }));
    const repeat = screen.getByRole("button", { name: text("player.repeat_all") });
    expect(repeat.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: text("player.leave") }));
    expect(await screen.findByText(text("player.logged"))).toBeTruthy();
  });

  it("writes a Session Log entry at the end, with the steps done", async () => {
    const live = await start();
    await live.data.load("session_log");
    live.actions.changePlaylist({ repeat: false });
    const count = Number(shown(live).step_count);
    for (let i = 0; i < 10 && shown(live).screen === "player"; i++) live.actions.playerCommand("done");
    expect(shown(live)).toMatchObject({ screen: "session_done", artifact_id: "7", steps_done: count });
    expect(shown(live).logged).toBeUndefined();
    await vi.waitFor(() => expect(shown(live).logged).toBe(true));
    // The page says it, so no toast does.
    expect(live.getState().toast).toBeNull();
    const { text: written } = service.called("POST", "/session-log")[0].body as { text: string };
    const [head, ...lines] = written.split("\n");
    expect(head).toContain("Yoga");
    expect(lines).toHaveLength(count);
    expect(live.data.get("session_log")).toMatchObject({ value: { length: 3 } });
    expect(await last(live, "player_finished")).toMatchObject({
      state_after: { screen: "session_done" },
      event_data: { finish_reason: "completed", steps_done: count },
    });
  });

  it("saves shuffle, random and repeat to the artifact, and nothing else of it", async () => {
    const live = await start();
    // Edited in another tab since the session started.
    const [yoga] = service.artifacts["1"];
    const edited = { ...yoga, document: { ...yoga.document, title: "Evening yoga" } };
    service.artifacts["1"] = [edited, ...service.artifacts["1"].slice(1)];
    live.actions.changePlaylist({ shuffle: true });
    live.actions.changePlaylist({ random: true });
    const playlist = { shuffle: false, random: true, repeat: true };
    expect(shown(live)).toMatchObject({ screen: "player", ...playlist });
    await vi.waitFor(() => expect(service.artifacts["1"][0].document).toEqual({ ...edited.document, playlist }));
    live.actions.closeSession();
    await vi.waitFor(() =>
      expect(shown(live)).toMatchObject({ screen: "artifact", artifact_title: "Evening yoga", ...playlist }),
    );
  });

  it("starts again with a playlist that is still being saved", async () => {
    const live = await start();
    let release = () => {};
    const held = new Promise<undefined>((resolve) => (release = () => resolve(undefined)));
    service.override = ({ method }) => (method === "PUT" ? (held as unknown as Promise<Answer>) : undefined);
    live.actions.changePlaylist({ repeat: false });
    await vi.waitFor(() => expect(service.called("PUT", "/artifacts/7")).toHaveLength(1));
    live.actions.playerCommand("exit");
    live.actions.startPlayer("7");
    expect(shown(live)).toMatchObject({ screen: "player", shuffle: false, repeat: false });
    // Another change saves the first one with it, and does not undo it.
    live.actions.changePlaylist({ shuffle: true });
    release();
    await vi.waitFor(() =>
      expect(service.artifacts["1"][0].document.playlist).toEqual({ shuffle: true, random: false, repeat: false }),
    );
  });

  it("starts again with the saved playlist when a change was not saved", async () => {
    const live = await start();
    service.override = ({ method }) => (method === "PUT" ? "unreachable" : undefined);
    live.actions.changePlaylist({ repeat: false });
    await vi.waitFor(() => expect(live.getState().toast?.kind).toBe("error"));
    live.actions.playerCommand("exit");
    live.actions.startPlayer("7");
    expect(shown(live)).toMatchObject({ screen: "player", repeat: true });
  });

  it("says when the playlist was not saved, and plays on with it", async () => {
    const live = await start();
    service.override = ({ method }) => (method === "PUT" ? "unreachable" : undefined);
    live.actions.changePlaylist({ shuffle: true });
    await vi.waitFor(() => expect(live.getState().toast?.kind).toBe("error"));
    expect(shown(live)).toMatchObject({ screen: "player", shuffle: true });
  });

  it("says when the entry was not saved", async () => {
    const live = await start();
    service.override = ({ path }) => (path === "/session-log" ? "unreachable" : undefined);
    live.actions.playerCommand("exit");
    await vi.waitFor(() => expect(live.getState().toast?.kind).toBe("error"));
    expect(shown(live)).toMatchObject({ screen: "session_done", logged: false });
  });

  it("leads from its end page to the Session Log, with the session in it", async () => {
    render(<LiveApp />);
    fireEvent.click(await screen.findByRole("button", { name: "Anna" }));
    fireEvent.click(await screen.findByRole("button", { name: text("artifact_list.open", { title: "Yoga" }) }));
    fireEvent.click(await screen.findByRole("button", { name: text("artifact.start") }));
    fireEvent.click(await screen.findByRole("button", { name: text("player.finish") }));
    fireEvent.click(await screen.findByRole("button", { name: text("session_done.log") }));
    expect(location.hash).toBe("#/session-log");
    const { text: written } = service.called("POST", "/session-log")[0].body as { text: string };
    await waitFor(() =>
      expect([...document.querySelectorAll(".log-text")].map((entry) => entry.textContent)).toContain(written.trim()),
    );
  });

  it("is done again from its end page, with its own entry, and back leads to the artifact", async () => {
    const live = await start();
    const entries = history.length;
    live.actions.playerCommand("exit");
    await vi.waitFor(() => expect(shown(live).logged).toBe(true));
    live.actions.startPlayer("7");
    expect(shown(live)).toMatchObject({ screen: "player", artifact_id: "7", steps_done: 0 });
    expect(location.hash).toBe("#/artifacts/7/play");
    expect(await last(live, "player_started")).toMatchObject({ state_before: { screen: "session_done" } });
    live.actions.playerCommand("exit");
    expect(shown(live)).toMatchObject({ screen: "session_done" });
    await vi.waitFor(() => expect(service.called("POST", "/session-log")).toHaveLength(2));
    expect(history.length).toBe(entries);
  });

  it("starts from the button on its end page", async () => {
    render(<LiveApp />);
    fireEvent.click(await screen.findByRole("button", { name: "Anna" }));
    fireEvent.click(await screen.findByRole("button", { name: text("artifact_list.open", { title: "Yoga" }) }));
    fireEvent.click(await screen.findByRole("button", { name: text("artifact.start") }));
    fireEvent.click(await screen.findByRole("button", { name: text("player.finish") }));
    fireEvent.click(await screen.findByRole("button", { name: text("session_done.again") }));
    expect(location.hash).toBe("#/artifacts/7/play");
    fireEvent.click(screen.getByRole("button", { name: text("player.finish") }));
    expect(screen.getByRole("heading", { name: text("session_done.title") })).toBeTruthy();
  });

  it("stops the last words of a session when it is done again", async () => {
    const live = await start();
    live.actions.changePlaylist({ random: false, repeat: false });
    for (let i = 0; i < 10 && shown(live).screen === "player"; i++) live.actions.playerCommand("done");
    expect(shown(live).screen).toBe("session_done");
    const order: string[] = [];
    speaker.stop.mockImplementation(() => void order.push("stop"));
    const play = speaker.play.getMockImplementation()!;
    speaker.play.mockImplementation((...args) => {
      order.push("play");
      return play(...args);
    });
    live.actions.startPlayer("7");
    await vi.waitFor(() => expect(order).toContain("play"));
    expect(order[0]).toBe("stop");
    live.actions.playerCommand("exit");
    speaker.stop.mockReset();
  });

  it("closes its end page to the artifact, which a refresh opens too", async () => {
    const live = await start();
    live.actions.playerCommand("exit");
    expect(location.hash).toBe("#/artifacts/7/done");
    expect(shown(open(location.hash))).toMatchObject({ screen: "artifact", artifact_id: "7" });
    history.replaceState(null, "", "#/artifacts/7/done");
    live.actions.navigate({ screen: "settings" });
    live.actions.back();
    expect(shown(live).screen).toBe("session_done");
    live.actions.closeSession();
    expect(shown(live)).toMatchObject({ screen: "artifact", artifact_id: "7" });
  });

  it("shows repeat as on while random is, on the page and in the player, and keeps the user's own choice", async () => {
    service.artifacts["1"][0].document.steps = [{ text: "Left hand red" }, { text: "Right foot blue" }];
    render(<LiveApp />);
    fireEvent.click(await screen.findByRole("button", { name: "Anna" }));
    fireEvent.click(await screen.findByRole("button", { name: text("artifact_list.open", { title: "Yoga" }) }));
    await screen.findByRole("button", { name: text("artifact.start") });
    const button = (setting: "random" | "repeat") =>
      screen.getByRole<HTMLButtonElement>("switch", {
        name: new RegExp(`^${text(`artifact.settings.${setting}.title`)}`),
      });
    const repeat = () => [button("repeat").getAttribute("aria-checked"), button("repeat").disabled];
    fireEvent.click(button("repeat"));
    expect(repeat()).toEqual(["false", false]);
    expect(screen.queryByText(text("artifact.endless"))).toBeNull();
    fireEvent.click(button("random"));
    expect(repeat()).toEqual(["true", true]);
    expect(screen.getByText(text("artifact.endless"))).toBeTruthy();
    await vi.waitFor(() =>
      expect(service.artifacts["1"][0].document.playlist).toEqual({ shuffle: false, random: true, repeat: false }),
    );

    fireEvent.click(screen.getByRole("button", { name: text("artifact.start") }));
    const toggle = () => screen.getByRole<HTMLButtonElement>("button", { name: text("player.repeat_all") });
    expect([toggle().getAttribute("aria-pressed"), toggle().disabled]).toEqual(["true", true]);
    // Well past the two steps there are, with one number for the step everywhere.
    for (let step = 1; step <= 7; step++) {
      expect(screen.getByText(text("player.step", { step }))).toBeTruthy();
      expect(screen.getByText(text("player.unit_step")).previousSibling?.textContent).toBe(String(step));
      fireEvent.click(screen.getByRole("button", { name: text("player.next") }));
    }
    fireEvent.click(screen.getByRole("button", { name: text("player.random") }));
    expect([toggle().getAttribute("aria-pressed"), toggle().disabled]).toEqual(["false", false]);
    fireEvent.click(screen.getByRole("button", { name: text("player.leave") }));
  });

  it("takes shuffle, random and repeat before the start, and saves them to the artifact", async () => {
    const live = await openAs(1, "#/artifacts/7");
    await live.data.load("artifacts");
    live.actions.changePlaylist({ random: true });
    live.actions.changePlaylist({ shuffle: true });
    const playlist = { shuffle: true, random: false, repeat: true };
    expect(shown(live)).toMatchObject({ screen: "artifact", ...playlist });
    await vi.waitFor(() => expect(service.artifacts["1"][0].document.playlist).toEqual(playlist));
    expect(await last(live, "player_playlist_changed")).toMatchObject({
      state_before: { screen: "artifact", random: true },
      state_after: { screen: "artifact", ...playlist },
    });
  });

  it("shows the artifact's own playlist again when a change before the start was not saved", async () => {
    const live = await openAs(1, "#/artifacts/7");
    await live.data.load("artifacts");
    service.override = ({ method }) => (method === "PUT" ? "unreachable" : undefined);
    live.actions.changePlaylist({ repeat: false });
    live.actions.changePlaylist({ shuffle: true });
    expect(shown(live)).toMatchObject({ shuffle: true, repeat: false });
    await vi.waitFor(() => expect(live.getState().toast?.kind).toBe("error"));
    expect(shown(live)).toMatchObject({ screen: "artifact", shuffle: false, repeat: true });
  });

  it.each([
    ["to another screen", (live: Live) => live.actions.navigate({ screen: "session_log" }), "session_log"],
    ["by logging out", (live: Live) => live.actions.logout(), "login"],
    ["by closing the page", () => window.dispatchEvent(new Event("pagehide")), "artifact"],
  ])("ends and is saved to its user when left %s", async (_name, leave, screenAfter) => {
    const live = await start();
    leave(live);
    expect(shown(live).screen).toBe(screenAfter);
    const [saved] = service.called("POST", "/session-log");
    expect(saved).toMatchObject({ token: "1", body: { text: expect.stringContaining("Yoga") } });
    expect(await last(live, "player_finished")).toMatchObject({
      user_id: "1",
      event_data: { finish_reason: "exited" },
    });
  });

  it("waits, paused, under the settings", async () => {
    const live = await start();
    live.actions.navigate({ screen: "settings" });
    expect(live.getState().previousScreen).toMatchObject({ screen: "player", player_state: "paused" });
    live.actions.back();
    expect(shown(live)).toMatchObject({ screen: "player", player_state: "paused" });
    expect(service.called("POST", "/session-log")).toHaveLength(0);
  });

  it("waits while a voice sample plays next to it, and a button ends the sample", async () => {
    const live = await start();
    await vi.waitFor(() => expect(speaker.play).toHaveBeenCalled());
    let end = () => {};
    speaker.play.mockImplementationOnce(() => new Promise<undefined>((resolve) => (end = () => resolve(undefined))));
    const sample = live.actions.previewVoice(voices[1].id);
    expect(shown(live)).toMatchObject({ screen: "player", player_state: "paused" });
    speaker.stop.mockClear();
    live.actions.playerCommand("resume");
    expect(speaker.stop).toHaveBeenCalled();
    expect(shown(live)).toMatchObject({ player_state: "playing" });
    end();
    await sample;
    expect(shown(live)).toMatchObject({ player_state: "playing" });
    await live.actions.previewVoice(voices[1].id);
    expect(shown(live)).toMatchObject({ player_state: "paused" });
    live.actions.playerCommand("resume");
    expect(shown(live)).toMatchObject({ player_state: "playing" });
  });

  it("goes back to the artifact with the browser's back button", async () => {
    const live = await start();
    history.back();
    await vi.waitFor(() => expect(shown(live).screen).toBe("artifact"));
    expect(await last(live, "player_finished")).toBeTruthy();
  });

  it("opens the artifact for a URL of the player, which only a click can start", async () => {
    const live = await openAs(1, "#/artifacts/5/play");
    expect(shown(live)).toMatchObject({ screen: "artifact", artifact_id: "5" });
    expect(location.hash).toBe("#/artifacts/5");
  });
});

describe("editing steps", () => {
  const openYoga = async () => {
    const live = await openAs(1, "#/artifacts/7");
    await live.data.load("artifacts");
    return live;
  };
  const stepsOf = (live: Live) => {
    const loaded = live.data.get("artifacts");
    return loaded.status === "ready" ? loaded.value[0].document.steps : [];
  };
  const stored = () => service.artifacts["1"][0].document;
  const puts = () => service.called("PUT", "/artifacts/7");
  const one = (words: string) => ({ step_kind: "counted" as const, steps: [{ text: words, reps: 3 }] });

  it("renames, measures, moves, removes and adds on the artifact's page, and saves it together", async () => {
    service.artifacts["1"][0].document.steps = [
      { text: "Squats", reps: 5 },
      { text: "Lunges", reps: 6 },
      { text: "Planks", reps: 7 },
    ];
    render(<LiveApp />);
    fireEvent.click(await screen.findByRole("button", { name: "Anna" }));
    fireEvent.click(await screen.findByRole("button", { name: text("artifact_list.open", { title: "Yoga" }) }));
    const press = (key: string, step: string) =>
      fireEvent.click(screen.getByRole("button", { name: text(`artifact.edit.${key}`, { step }) }));
    await screen.findByText("Squats");

    press("rename", "Squats");
    const field = screen.getByLabelText(text("artifact.edit.name"));
    fireEvent.change(field, { target: { value: "  Deep   squats " } });
    fireEvent.keyDown(field, { key: "Enter" });
    press("more", "Deep squats");
    press("down", "Deep squats");
    press("remove", "Planks");
    fireEvent.change(screen.getByLabelText(text("artifact.edit.add")), { target: { value: "Rest" } });
    fireEvent.click(screen.getByRole("button", { name: text("artifact.edit.add_now") }));

    const { reps_by, defaults } = config["content/artifact_editing.json"];
    const steps = [
      { text: "Lunges", reps: 6 },
      { text: "Deep squats", reps: 5 + reps_by },
      { text: "Rest", reps: defaults.reps },
    ];
    expect(screen.getAllByRole("listitem").filter((row) => row.className === "steps-item")).toHaveLength(3);
    expect(puts()).toHaveLength(0);
    // Leaving the page saves without the wait.
    fireEvent.click(screen.getByRole("button", { name: text("artifact.to_list") }));
    await vi.waitFor(() => expect(stored().steps).toEqual(steps));
    expect(puts()).toHaveLength(1);
    expect(puts()[0].body).toMatchObject({ step_kind: "counted" });
  });

  it("keeps each step's amounts when they are measured another way and back, renamed and moved meanwhile", async () => {
    const steps = ["Same", "Same", "Other"].map((name, index) => ({ text: name, seconds: 7 + index }));
    service.artifacts["1"][0].document.steps = steps;
    await openYoga();
    render(<LiveApp />);
    const press = (name: string, nth = 0) => fireEvent.click(screen.getAllByRole("button", { name })[nth]);
    const saved = (seconds: (number | undefined)[]) =>
      vi.waitFor(() => expect(stored().steps.map((step) => step.seconds)).toEqual(seconds), { timeout: 3000 });
    await screen.findByText("Other");

    press(text("artifact.measure.counted"));
    // Its answer replaces the steps on the page with the service's.
    await saved([undefined, undefined, undefined]);
    await settled();
    press(text("artifact.edit.down", { step: "Same" }));
    press(text("artifact.edit.rename", { step: "Other" }));
    const field = screen.getByLabelText(text("artifact.edit.name"));
    fireEvent.change(field, { target: { value: "Renamed" } });
    fireEvent.keyDown(field, { key: "Enter" });
    press(text("artifact.measure.timed"));
    await saved([steps[1].seconds, steps[0].seconds, steps[2].seconds]);
    expect(stored().steps[2].text).toBe("Renamed");
  });

  it("hides the answers until asked, also while a question is edited, and keeps them", async () => {
    service.artifacts["1"][0].document.steps = [
      { text: "Two plus two?", answer: "Four" },
      { text: "One plus one?", answer: "Two" },
    ];
    const live = await openYoga();
    render(
      <AppContext.Provider value={{ ...live, state: live.getState() }}>
        <ArtifactScreen screen={shown(live)} />
      </AppContext.Provider>,
    );
    const answer = text("artifact.answer", { answer: "Four" });
    const edit = () =>
      fireEvent.click(screen.getByRole("button", { name: text("artifact.edit.rename", { step: "Two plus two?" }) }));
    expect(screen.queryByText(answer)).toBeNull();
    edit();
    expect(screen.queryByLabelText(text("artifact.edit.answer"))).toBeNull();
    const name = screen.getByLabelText(text("artifact.edit.name"));
    fireEvent.change(name, { target: { value: "Two and two?" } });
    fireEvent.keyDown(name, { key: "Enter" });
    expect(stepsOf(live)[0]).toEqual({ text: "Two and two?", answer: "Four" });

    fireEvent.click(screen.getByRole("switch", { name: new RegExp(text("artifact.show_answers.title")) }));
    expect(screen.getByText(answer)).toBeTruthy();
    // A new question gives nothing away, so its answer is asked for in any case.
    fireEvent.click(screen.getByRole("switch", { name: new RegExp(text("artifact.show_answers.title")) }));
    fireEvent.change(screen.getByLabelText(text("artifact.edit.add")), { target: { value: "Three plus one?" } });
    fireEvent.click(screen.getByRole("button", { name: text("artifact.edit.add_now") }));
    expect(screen.getByLabelText(text("artifact.edit.answer"))).toBeTruthy();
  });

  it("leaves a step as it was on Escape, and keeps the last one", async () => {
    service.artifacts["1"][0].document.steps = [{ text: "Squats", reps: 5 }];
    render(<LiveApp />);
    fireEvent.click(await screen.findByRole("button", { name: "Anna" }));
    fireEvent.click(await screen.findByRole("button", { name: text("artifact_list.open", { title: "Yoga" }) }));
    fireEvent.click(await screen.findByRole("button", { name: text("artifact.edit.rename", { step: "Squats" }) }));
    const field = screen.getByLabelText(text("artifact.edit.name"));
    fireEvent.change(field, { target: { value: "Other" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.getByText("Squats")).toBeTruthy();
    const remove = screen.getByRole("button", { name: text("artifact.edit.remove", { step: "Squats" }) });
    expect(remove.hasAttribute("disabled")).toBe(true);
  });

  it("saves after a pause, and plays what is not saved yet", async () => {
    const live = await openYoga();
    vi.useFakeTimers();
    live.actions.changeSteps("7", one("First"));
    live.actions.changeSteps("7", one("Second"));
    const pause = config["content/artifact_editing.json"].save_after_seconds * 1000;
    await vi.advanceTimersByTimeAsync(pause - 1);
    expect(puts()).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(puts()).toHaveLength(1);
    expect(stored().steps).toEqual(one("Second").steps);
    live.actions.changeSteps("7", one("Third"));
    live.actions.startPlayer("7");
    expect(shown(live)).toMatchObject({ screen: "player", step_text: "Third", step_count: 1 });
  });

  it("calls nothing once the app is stopped", async () => {
    const live = await openYoga();
    vi.useFakeTimers();
    live.actions.changeSteps("7", one("Late"));
    stops.splice(0).forEach((stop) => stop());
    service.calls.length = 0;
    await vi.advanceTimersByTimeAsync(config["content/artifact_editing.json"].save_after_seconds * 2000);
    expect(service.calls).toEqual([]);
  });

  it("keeps a change when the list is read before it is saved", async () => {
    const live = await openYoga();
    live.actions.changeSteps("7", one("Mine"));
    await live.data.load("artifacts");
    expect(stepsOf(live)).toEqual(one("Mine").steps);
  });

  it("goes back to what was saved last, not to a list asked for before that", async () => {
    const live = await openYoga();
    const old = structuredClone(service.artifacts["1"]);
    let answerOld: (answer: Answer) => void = () => {};
    let lists = 0;
    let fails = false;
    service.override = ({ method, path }) => {
      if (method === "PUT" && fails) return "unreachable";
      if (method !== "GET" || path !== "/artifacts") return undefined;
      // The first is answered late, and the one made in its place not at all.
      return new Promise((resolve) => {
        if (++lists === 1) answerOld = resolve;
      });
    };
    void live.data.load("artifacts");
    await vi.waitFor(() => expect(lists).toBe(1));
    live.actions.changeSteps("7", one("Saved"));
    live.actions.navigate({ screen: "artifact_list" });
    await vi.waitFor(() => expect(stored().steps).toEqual(one("Saved").steps));
    await settled();

    fails = true;
    live.actions.changeSteps("7", one("Lost"));
    answerOld({ status: 200, body: { artifacts: old } });
    await vi.waitFor(() => expect(lists).toBe(2));
    live.actions.navigate({ screen: "session_log" });
    await vi.waitFor(() => expect(live.getState().toast?.kind).toBe("error"));
    expect(stepsOf(live)).toEqual(one("Saved").steps);
  });

  it("shows the stored steps again when a change was not saved", async () => {
    const live = await openYoga();
    const before = stepsOf(live);
    service.override = ({ method }) => (method === "PUT" ? "unreachable" : undefined);
    live.actions.changeSteps("7", one("Lost"));
    live.actions.changePlaylist({ shuffle: true });
    await vi.waitFor(() => expect(live.getState().toast?.kind).toBe("error"));
    expect(stepsOf(live)).toEqual(before);
    expect(shown(live)).toMatchObject({ shuffle: false, step_count: before.length });
  });

  it("saves in one call when the page closes, with no answer to wait for", async () => {
    const live = await openYoga();
    service.calls.length = 0;
    live.actions.changeSteps("7", one("Last"));
    window.dispatchEvent(new Event("pagehide"));
    await settled();
    expect(service.called("GET", "/artifacts/7")).toHaveLength(0);
    expect(stored().steps).toEqual(one("Last").steps);
  });

  it("asks before the page closes only while a change too long to send then is not saved", async () => {
    const live = await openYoga();
    const asks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    const { keepalive_max_bytes } = config["telemetry/sending.json"];
    // Three bytes a character, so the limit is met in bytes and not in characters.
    const steps = [{ text: "語".repeat(Math.ceil(keepalive_max_bytes / 3)) }];
    expect(asks()).toBe(false);
    live.actions.changeSteps("7", one("Short"));
    expect(asks()).toBe(false);
    live.actions.changeSteps("7", { ...one("Long"), steps });
    expect(asks()).toBe(true);
    // Saved while the browser asks, with no other action.
    await vi.waitFor(() => expect(stored().steps).toEqual(steps));
    await settled();
    expect(asks()).toBe(false);

    const sent = vi.fn(fetch);
    vi.stubGlobal("fetch", sent);
    const kept = () => sent.mock.calls.find(([, init]) => init?.method === "PUT")![1]!.keepalive;
    live.actions.changeSteps("7", { ...one("Long"), steps: [...steps, { text: "More" }] });
    window.dispatchEvent(new Event("pagehide"));
    expect(kept()).toBe(false);
    await settled();
    sent.mockClear();
    live.actions.changeSteps("7", one("Short"));
    window.dispatchEvent(new Event("pagehide"));
    expect(kept()).toBe(true);
  });

  it.each([["GET"], ["PUT"]])(
    "sends the last changes when the page closes during a %s that never ends",
    async (method) => {
      const live = await openYoga();
      // The one under way ends with the page. Those after it are answered.
      const real = fetch;
      let stuck: RequestInit | undefined;
      vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
        if (stuck || !url.endsWith("/artifacts/7") || (init.method ?? "GET") !== method) return real(url, init);
        stuck = init;
        return new Promise((_resolve, reject) =>
          init.signal!.addEventListener("abort", () => reject(new DOMException("", "AbortError"))),
        );
      });
      live.actions.changeSteps("7", one("First"));
      live.actions.navigate({ screen: "artifact_list" });
      await vi.waitFor(() => expect(stuck).toBeTruthy());
      if (method === "PUT") live.actions.changeSteps("7", one("Second"));
      service.calls.length = 0;
      window.dispatchEvent(new Event("pagehide"));
      // Before any answer: nothing after this turn is sure to run.
      await Promise.resolve();
      expect(service.called("PUT", "/artifacts/7")).toHaveLength(1);
      await settled();
      expect(stored().steps).toEqual(one(method === "PUT" ? "Second" : "First").steps);
      expect(service.called("PUT", "/artifacts/7")).toHaveLength(1);
      expect(live.getState().toast?.kind).not.toBe("error");
      // A page that comes back saves on.
      live.actions.changeSteps("7", one("Back"));
      live.actions.navigate({ screen: "session_log" });
      await vi.waitFor(() => expect(stored().steps).toEqual(one("Back").steps));
    },
  );
});

describe("a refresh", () => {
  it.each([
    ["#/artifacts", { screen: "artifact_list", artifact_count: 2 }],
    ["#/artifacts/5", { screen: "artifact", artifact_id: "5", artifact_title: "Twister", step_count: 2 }],
    ["#/session-log", { screen: "session_log", session_count: 2 }],
  ])("keeps the user and the screen at %s", async (hash, expected) => {
    const live = await openAs(1, hash);
    expect(live.getState()).toMatchObject({ userId: "1", userName: "Anna" });
    await Promise.all([live.data.load("artifacts"), live.data.load("session_log")]);
    expect(shown(live)).toMatchObject(expected);
    expect(location.hash).toBe(hash);
    // The last visit's events come first: those of this one start at the last app_opened.
    const sent = await events(live);
    const visit = sent.slice(sent.findLastIndex((e) => e.event === "app_opened"));
    expect(visit.map((e) => e.event)).toEqual(["app_opened", "screen_loaded"]);
    expect(visit[0]).toMatchObject({ user_id: "1", event_data: { restored: true } });
    expect(visit[1].state_before).toEqual(visit[0].state_after);
    expect(visit[1].state_after).toMatchObject(expected);
    // Reading the same again is nothing new.
    await Promise.all([live.data.load("artifacts"), live.data.load("session_log")]);
    expect((await events(live)).length).toBe(sent.length);
  });

  it("keeps settings open over the open artifact", async () => {
    const before = await openAs(1);
    before.actions.navigate({ screen: "artifact", artifact_id: "7" });
    before.actions.navigate({ screen: "settings" });
    const live = open(location.hash);
    expect(shown(live)).toMatchObject({ screen: "settings", voice_id: voices[0].id });
    live.actions.back();
    expect(shown(live)).toMatchObject({ screen: "artifact", artifact_id: "7" });
  });

  it("follows a URL to settings over another artifact", async () => {
    const over = (id: string) => hashOf({ screen: "settings" }, { screen: "artifact", artifact_id: id })!;
    const live = await openAs(1, over("7"));
    await live.data.load("artifacts");
    const other = over("5");
    history.pushState(null, "", other);
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(live.getState().previousScreen).toMatchObject({ artifact_id: "5", artifact_title: "Twister" });
    expect(location.hash).toBe(other);
  });

  it.each(["", "#/nowhere", "#/artifacts/%E0%A4%A", "#/login"])("lands on the artifacts from %j", async (hash) => {
    const live = await openAs(1, hash || "/");
    expect(shown(live).screen).toBe(config["system/routes.json"].home);
    expect((await events(live)).at(-1)!.event_data).toEqual({ restored: false });
  });

  it("asks for a login before a screen that needs one", () => {
    const live = open("#/artifacts/7");
    expect(shown(live)).toEqual({ screen: "login" });
    expect(location.hash).toBe("#/login");
  });

  it("follows the browser's back button", async () => {
    const live = await openAs(1);
    live.actions.navigate({ screen: "artifact", artifact_id: "7" });
    history.back();
    await waitFor(() => expect(shown(live).screen).toBe("artifact_list"));
  });
});

describe("artifacts and the Session Log", () => {
  it("opens an artifact, with its steps", async () => {
    await openAs(1);
    render(<LiveApp />);
    fireEvent.click(await screen.findByRole("button", { name: text("artifact_list.open", { title: "Yoga" }) }));
    expect(await screen.findByText("Yoga step")).toBeTruthy();
    expect(screen.getByText("1 min 30 s")).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: new RegExp(text("artifact.show_answers.title")) }));
    expect(screen.getByText(text("artifact.answer", { answer: "Yoga answer" }))).toBeTruthy();
  });

  it("says when the artifact is gone", async () => {
    await openAs(1);
    history.replaceState(null, "", "#/artifacts/404");
    render(<LiveApp />);
    expect(await screen.findByText(text("artifact.not_found"))).toBeTruthy();
  });

  const openLog = async () => {
    await openAs(1);
    history.replaceState(null, "", "#/session-log");
    render(<LiveApp />);
    await screen.findByText("Twister");
  };
  const editor = () => screen.getByLabelText<HTMLTextAreaElement>(text("session_log.label"));
  const type = (value: string) => fireEvent.change(editor(), { target: { value } });
  const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

  it("adds an entry written by hand", async () => {
    await openLog();
    press(text("session_log.add"));
    expect(document.activeElement).toBe(editor());
    type("Went for a run");
    press(text("common.save"));
    expect(await screen.findByText("Went for a run", { selector: ".log-text" })).toBeTruthy();
    expect(service.called("POST", "/session-log")[0].body).toEqual({ text: "Went for a run" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    press(text("session_log.add"));
    expect(editor().value).toBe("");
  });

  it("changes an entry in its place, and keeps the text when that fails", async () => {
    await openLog();
    press(/^Edit the entry Twister/);
    expect(editor().value).toBe("Twister");
    type("Twister\nWe fell");
    service.override = ({ method }) => (method === "PUT" ? "unreachable" : undefined);
    press(text("common.save"));
    await waitFor(() => expect(screen.getByRole("dialog").querySelector(".card--error")).toBeTruthy());
    expect(editor().value).toBe("Twister\nWe fell");
    service.override = () => undefined;
    press(text("common.save"));
    await waitFor(() =>
      expect([...document.querySelectorAll(".log-text")].map((e) => e.textContent)).toEqual([
        "Yoga",
        "Twister\nWe fell",
      ]),
    );
    expect(service.called("PUT", "/session-log/3")).toHaveLength(2);
  });

  it("keeps unsaved text when the editor is closed, but not when it is cancelled", async () => {
    await openLog();
    const edit = /^Edit the entry Yoga/;
    press(edit);
    type("Half a thought");
    press(text("common.close"));
    press(edit);
    expect(editor().value).toBe("Half a thought");
    press(text("common.cancel"));
    press(edit);
    expect(editor().value).toBe("Yoga");
    press(text("common.cancel"));
    press(text("session_log.add"));
    expect(editor().value).toBe("");
    expect(service.calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("still waits for a save when its entry is opened again, also with the text unchanged", async () => {
    await openLog();
    const edit = /^Edit the entry Yoga/;
    const saved: Answer = { status: 200, body: service.entries["1"][0] };
    let answer = () => {};
    service.override = ({ method }) =>
      method === "PUT" ? new Promise<Answer>((resolve) => (answer = () => resolve(saved))) : undefined;
    press(edit);
    press(text("common.save"));
    press(text("common.close"));
    press(edit);
    expect(editor().readOnly).toBe(true);
    await waitFor(() => expect(service.called("PUT", "/session-log/4")).toHaveLength(1));
    answer();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    press(edit);
    expect(editor().readOnly).toBe(false);
  });

  it("deletes an entry only after asking", async () => {
    await openAs(1);
    history.replaceState(null, "", "#/session-log");
    render(<LiveApp />);
    const [first] = await screen.findAllByRole("button", { name: /^Delete the entry Yoga/ });
    fireEvent.click(first);
    expect(service.calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(await screen.findByRole("button", { name: text("common.delete") }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Delete the entry Yoga/ })).toBeNull());
    expect(service.called("DELETE", "/session-log/4")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /^Delete the entry Twister/ })).toBeTruthy();
  });

  const titles = (live: Live) => {
    const loaded = live.data.get("artifacts");
    return loaded.status === "ready" ? loaded.value.map((a) => a.document.title) : loaded.status;
  };

  it("deletes an artifact at once, and records the new count", async () => {
    const live = await openAs(1);
    live.actions.askDelete({ kind: "artifacts", id: "7", title: "Yoga" });
    live.actions.confirmDelete();
    expect(titles(live)).toEqual(["Twister"]);
    expect(shown(live).artifact_count).toBe(1);
  });

  it("puts an artifact back in its place when the service did not delete it", async () => {
    const live = await openAs(1);
    service.override = ({ method }) => (method === "DELETE" ? "unreachable" : undefined);
    live.actions.askDelete({ kind: "artifacts", id: "7", title: "Yoga" });
    live.actions.confirmDelete();
    await waitFor(() => expect(live.getState().toast?.kind).toBe("error"));
    expect(titles(live)).toEqual(["Yoga", "Twister"]);
  });

  it("does not bring a deleted artifact back from a list read before", async () => {
    const live = await openAs(1);
    const read = live.data.load("artifacts");
    live.actions.askDelete({ kind: "artifacts", id: "7", title: "Yoga" });
    live.actions.confirmDelete();
    await read;
    await settled();
    expect(titles(live)).toEqual(["Twister"]);
  });
});

describe("creating with AI", () => {
  const pending = {
    task_id: "t_1",
    status: "pending" as const,
    prompt: examples[0].prompt,
    artifact: null,
    error: null,
    client_polling: { interval_seconds: 0.01, give_up_after_seconds: 5 },
  };
  const done = { ...pending, status: "succeeded" as const, artifact: artifact(20, "Made"), client_polling: null };
  const error = { code: "artifact_no_steps", message: "Nothing playable." };

  it("sends the request, waits, and opens the artifact", async () => {
    service.task = pending;
    const live = await openAs(2);
    live.actions.pickExample(examples[0]);
    live.actions.submitCreate();
    expect(shown(live).screen).toBe("create");
    await waitFor(() => expect(shown(live)).toEqual({ screen: "create", task_id: "t_1" }));
    expect(service.called("POST", "/artifact-tasks/create")[0].body).toEqual({ prompt: examples[0].prompt });
    expect(live.getState().create.status).toBe("waiting");

    service.task = done;
    await waitFor(() => expect(shown(live)).toMatchObject({ screen: "artifact", artifact_id: "20", step_count: 2 }));
    const picked = (await events(live)).find((e) => e.event === "example_prompt_picked")!;
    expect(picked).toMatchObject({
      state_before: { screen: "artifact_list", artifact_count: 0 },
      state_after: { screen: "create" },
      event_data: { example_prompt_id: examples[0].id, prompt: examples[0].prompt },
    });
  });

  it("offers the examples on the create page too, until the user writes their own", async () => {
    const live = await openAs(1);
    live.actions.openCreate();
    history.replaceState(null, "", "#/create");
    render(<LiveApp />);
    fireEvent.click(await screen.findByText(examples[0].title));
    const box = screen.getByLabelText<HTMLTextAreaElement>(text("create.label"));
    expect(box.value).toBe(examples[0].prompt);
    expect(document.activeElement).toBe(box);
    // Another one can take its place.
    fireEvent.click(screen.getByText(examples[1].title));
    expect(box.value).toBe(examples[1].prompt);
    fireEvent.change(box, { target: { value: "My own" } });
    expect(screen.queryByText(examples[0].title)).toBeNull();
    fireEvent.change(box, { target: { value: "" } });
    expect(screen.getByText(examples[0].title)).toBeTruthy();
  });

  it("records an example picked on the create page", async () => {
    const live = await openAs(1);
    live.actions.openCreate();
    live.actions.pickExample(examples[1]);
    expect((await events(live)).at(-1)).toMatchObject({
      event: "example_prompt_picked",
      state_before: { screen: "create" },
      state_after: { screen: "create" },
      event_data: { example_prompt_id: examples[1].id },
    });
  });

  it("fills the box with an example, and sends only what the user made of it", async () => {
    service.task = pending;
    render(<LiveApp />);
    fireEvent.click(await screen.findByRole("button", { name: service.users[1].name }));
    fireEvent.click(await screen.findByText(examples[0].title));
    const box = screen.getByLabelText<HTMLTextAreaElement>(text("create.label"));
    expect(box.value).toBe(examples[0].prompt);
    await settled();
    expect(service.called("POST", "/artifact-tasks/create")).toHaveLength(0);
    fireEvent.change(box, { target: { value: "My own version" } });
    fireEvent.click(screen.getByRole("button", { name: text("create.submit") }));
    await waitFor(() => expect(service.called("POST", "/artifact-tasks/create")).toHaveLength(1));
    expect(service.called("POST", "/artifact-tasks/create")[0].body).toEqual({ prompt: "My own version" });
  });

  it("opens an empty box from a list with artifacts", async () => {
    render(<LiveApp />);
    fireEvent.click(await screen.findByRole("button", { name: "Anna" }));
    await screen.findByText("Yoga");
    fireEvent.click(screen.getByRole("button", { name: text("artifact_list.create") }));
    expect(screen.getByLabelText<HTMLTextAreaElement>(text("create.label")).value).toBe("");
  });

  it("keeps unsent text for the next visit, but not a request it no longer waits for", async () => {
    const live = await openAs(1);
    live.actions.openCreate();
    live.actions.editPrompt("Half a thought");
    live.actions.navigate({ screen: "artifact_list" });
    live.actions.openCreate();
    expect(live.getState().create.prompt).toBe("Half a thought");
    service.task = { ...pending, client_polling: { interval_seconds: 0.01, give_up_after_seconds: 0 } };
    live.actions.submitCreate();
    await waitFor(() => expect(live.getState().create.status).toBe("gave_up"));
    live.actions.navigate({ screen: "artifact_list" });
    live.actions.openCreate();
    expect(live.getState().create).toEqual(EMPTY_REQUEST);
    expect(shown(live)).toEqual({ screen: "create" });
  });

  it("goes on after a refresh", async () => {
    service.task = pending;
    const live = await openAs(2, "#/create?task_id=t_1");
    await waitFor(() => expect(live.getState().create.prompt).toBe(pending.prompt));
    service.task = done;
    await waitFor(() => expect(shown(live).screen).toBe("artifact"));
    expect(service.called("POST", "/artifact-tasks/create")).toHaveLength(0);
  });

  it("tells a user who went elsewhere", async () => {
    service.task = pending;
    const live = await openAs(2);
    live.actions.pickExample(examples[0]);
    live.actions.submitCreate();
    await waitFor(() => expect(live.getState().create.status).toBe("waiting"));
    live.actions.navigate({ screen: "session_log" });
    service.task = done;
    await waitFor(() => expect(live.getState().toast?.message).toBe(text("create.ready", { title: "Made" })));
    expect(shown(live).screen).toBe("session_log");
  });

  it("keeps the request when it failed, to change and send again", async () => {
    service.task = { ...pending, status: "failed", error, client_polling: null };
    const live = await openAs(2);
    live.actions.pickExample(examples[0]);
    live.actions.submitCreate();
    await waitFor(() => expect(live.getState().create.status).toBe("failed"));
    expect(live.getState().create.prompt).toBe(examples[0].prompt);
    expect((await events(live)).at(-1)).toMatchObject({
      event: "client_error",
      event_data: { error_code: error.code },
    });
    service.task = done;
    live.actions.submitCreate();
    await waitFor(() => expect(shown(live).screen).toBe("artifact"));
  });

  describe("back to an earlier request", () => {
    const earlier = { ...pending, task_id: "t_0", prompt: "The earlier request" };
    /** On the create screen of t_1, or with t_1 finished elsewhere; then a URL of t_0. */
    async function backTo(hash: string, answer: Answer) {
      service.task = pending;
      const live = await openAs(2);
      live.actions.pickExample(examples[0]);
      live.actions.submitCreate();
      await waitFor(() => expect(live.getState().create.taskId).toBe("t_1"));
      service.override = ({ path }) => (path === "/artifact-tasks/t_0" ? answer : undefined);
      history.pushState(null, "", hash);
      window.dispatchEvent(new PopStateEvent("popstate"));
      return live;
    }

    it.each(["#/create?task_id=t_0", hashOf({ screen: "settings" }, { screen: "create", task_id: "t_0" })!])(
      "shows that request at %s, and leaves the other one",
      async (hash) => {
        const live = await backTo(hash, { status: 200, body: earlier });
        expect(location.hash).toBe(hash);
        await waitFor(() => expect(live.getState().create).toMatchObject({ taskId: "t_0", prompt: earlier.prompt }));
        service.task = done;
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(live.getState().create.taskId).toBe("t_0");
        expect(location.hash).toBe(hash);
      },
    );

    it("opens the artifact when that request is done", async () => {
      const live = await backTo("#/create?task_id=t_0", { status: 200, body: { ...done, task_id: "t_0" } });
      await waitFor(() => expect(shown(live)).toMatchObject({ screen: "artifact", artifact_id: "20" }));
    });

    it("does not say a request the service forgot has failed", async () => {
      const forgotten = { error: { code: "artifact_task_not_found", message: "No such task." } };
      const live = await backTo("#/create?task_id=t_0", { status: 404, body: forgotten });
      await waitFor(() => expect(live.getState().create.error).toBe(text("create.forgotten")));
    });

    it("reports a failure once after going back and forth", async () => {
      const live = await backTo("#/create?task_id=t_0", { status: 200, body: earlier });
      history.pushState(null, "", "#/create?task_id=t_1");
      window.dispatchEvent(new PopStateEvent("popstate"));
      service.task = { ...pending, status: "failed", error, client_polling: null };
      await waitFor(() => expect(live.getState().create.status).toBe("failed"));
      await new Promise((resolve) => setTimeout(resolve, 50));
      await events(live);
      expect(service.names().filter((name) => name === "client_error")).toHaveLength(1);
    });
  });

  it("stops waiting when the service says to", async () => {
    service.task = { ...pending, client_polling: { interval_seconds: 0.01, give_up_after_seconds: 0 } };
    const live = await openAs(2);
    live.actions.pickExample(examples[0]);
    live.actions.submitCreate();
    await waitFor(() => expect(live.getState().create.status).toBe("gave_up"));
  });
});

describe("settings", () => {
  it("saves the theme and the voice, the last choice last", async () => {
    const live = await openAs(1);
    live.actions.navigate({ screen: "settings" });
    live.actions.setTheme(allThemes[1].id);
    live.actions.setTheme(allThemes[2].id);
    live.actions.setVoice(voices[1].id);
    expect(shown(live)).toMatchObject({ theme: allThemes[2].id, voice_id: voices[1].id });
    await waitFor(() => expect(service.called("PATCH", "/users/me/settings")).toHaveLength(3));
    await settled();
    expect(service.users[0].settings).toEqual({ theme: allThemes[2].id, voice_id: voices[1].id });
    expect(live.getState()).toMatchObject({ themeId: allThemes[2].id, voiceId: voices[1].id });
  });

  it("goes back to what the service holds when a save fails", async () => {
    const live = await openAs(1);
    service.override = ({ method }) => (method === "PATCH" ? "unreachable" : undefined);
    live.actions.setTheme(allThemes[2].id);
    await waitFor(() => expect(live.getState().themeId).toBe(allThemes[0].id));
    expect(live.getState().toast?.kind).toBe("error");
  });

  it("saves a choice made just before logout to the user who made it", async () => {
    const live = await openAs(1);
    live.actions.setTheme(allThemes[2].id);
    live.actions.logout();
    await live.actions.login(2);
    await settled();
    expect(service.users.map((u) => u.settings.theme)).toEqual([allThemes[2].id, allThemes[1].id]);
    expect(live.getState().themeId).toBe(allThemes[1].id);
  });

  it("plays a sample of a voice, and records the voice in use beside it", async () => {
    const live = await openAs(1);
    live.actions.navigate({ screen: "settings" });
    await live.actions.previewVoice(voices[1].id);
    expect(service.called("POST", "/speech")[0].body).toMatchObject({ voice_id: voices[1].id });
    expect((await events(live)).at(-1)).toMatchObject({
      event: "voice_previewed",
      state_before: { screen: "settings", voice_id: voices[0].id },
      event_data: { voice_id: voices[1].id, current_voice_id: voices[0].id },
    });
  });

  it("records no preview when the voice did not play", async () => {
    const live = await openAs(1);
    live.actions.navigate({ screen: "settings" });
    service.override = ({ path }) =>
      path === "/speech"
        ? { status: 503, body: { error: { code: "speech_unavailable", message: "No key." } } }
        : undefined;
    await live.actions.previewVoice(voices[1].id);
    expect(live.getState().toast?.message).toBe("No key.");
    await events(live);
    expect(service.names()).not.toContain("voice_previewed");
  });

  it("lists the service's voices to a logged-in user, and only themes before login", async () => {
    history.replaceState(null, "", "#/settings");
    const first = render(<LiveApp />);
    expect(await screen.findByRole("radiogroup", { name: text("settings.theme") })).toBeTruthy();
    expect(screen.queryByRole("radiogroup", { name: text("settings.voice") })).toBeNull();
    first.unmount();

    await openAs(1);
    history.replaceState(null, "", "#/settings");
    render(<LiveApp />);
    const row = await screen.findByRole("radio", { name: voices[1].name });
    await act(async () => fireEvent.click(row));
    expect(row.getAttribute("aria-checked")).toBe("true");
  });
});

describe("telemetry", () => {
  it("records each move once, with the user it belongs to", async () => {
    const live = await openAs(1);
    live.actions.navigate({ screen: "artifact", artifact_id: "7" });
    expect(shown(live)).toMatchObject({
      artifact_title: "Yoga",
      artifact_updated_at: artifact(7, "Yoga").updated_at,
    });
    live.actions.logout();
    const sent = await events(live);
    expect(sent.map((e) => [e.event, e.state_before?.screen, e.state_after?.screen, e.user_id])).toEqual([
      ["app_opened", undefined, "login", null],
      ["screen_viewed", "login", "artifact_list", "1"],
      ["screen_viewed", "artifact_list", "artifact", "1"],
      ["screen_viewed", "artifact", "login", null],
    ]);
    expect(sent[1].state_after).toEqual({ screen: "artifact_list", artifact_count: 2 });
  });
});
