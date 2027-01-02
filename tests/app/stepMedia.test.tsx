// Images and videos of steps: asking AI for one, and where they show.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppContext, replayActions } from "../../src/app/AppContext";
import { AppView } from "../../src/app/AppView";
import { createLive, type Live } from "../../src/app/live";
import { LiveApp } from "../../src/app/LiveApp";
import { initialState, MANUAL_ID } from "../../src/app/state";
import { mediaUrl, replayApi } from "../../src/core/api";
import { config } from "../../src/core/config";
import { text } from "../../src/core/text";
import { replayData } from "../../src/data/replay";
import {
  artifactById,
  type Artifact,
  type MediaKind,
  type MediaReference,
  type PassedData,
  type StepMedia,
  type StepMediaTask,
} from "../../src/data/shapes";
import { replayTelemetry } from "../../src/telemetry/telemetry";
import { artifact, fakeService, type Answer } from "./service";

const image: StepMedia = { id: "m_new", kind: "image" };
const old: StepMedia = { id: "m_old", kind: "video" };
const pending: StepMediaTask = {
  task_id: "t_5",
  status: "pending",
  media: null,
  error: null,
  client_polling: { interval_seconds: 0.01, give_up_after_seconds: 5 },
};
const references: MediaReference[] = [
  { reference: { type: "media", id: "m_r" }, source: "this_artifact", name: "Squats", still_url: "/media/m_r/still" },
  { reference: { type: "default", id: "d_1" }, source: "default", name: "Woman", still_url: "/reference-images/d_1" },
];
const speaker = { play: vi.fn(async () => undefined), stop: vi.fn(), unlock: vi.fn() };
let service: ReturnType<typeof fakeService>;
let task: StepMediaTask;
let stop: (() => void) | undefined;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
  service = fakeService();
  task = pending;
  service.override = ({ path }): Answer | undefined =>
    path.startsWith("/step-media-tasks")
      ? { status: 200, body: task }
      : path.endsWith("/references")
        ? { status: 200, body: { references } }
        : undefined;
});
afterEach(async () => {
  stop?.();
  stop = undefined;
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 0));
  vi.unstubAllGlobals();
});

const stored = () => service.artifacts["1"][0];
/** As the service does when a drawing is done: the step has the image before the task says so. */
function finish(index: number): void {
  const steps = stored().document.steps.map((step, at) => (at === index ? { ...step, media: image } : step));
  service.artifacts["1"][0] = { ...stored(), document: { ...stored().document, steps } };
  task = { ...pending, status: "succeeded", media: image, client_polling: null };
}
async function openPage(): Promise<Live> {
  const live = createLive(speaker);
  stop = live.start();
  await live.actions.login(1);
  live.actions.navigate({ screen: "artifact", artifact_id: "7" });
  return live;
}
const stepsOf = (live: Live) => {
  const loaded = live.data.get("artifacts");
  return loaded.status === "ready" ? artifactById(loaded.value, 7)!.document.steps : [];
};
const asked = () => service.called("POST", "/step-media-tasks");

/** Opens the window, and asks with the image it has picked. */
async function draw(live: Live, index: number, kind: MediaKind, artifactId = "7"): Promise<void> {
  live.actions.openDrawing(artifactId, index, kind);
  await waitFor(() => expect(live.getState().drawingDraft?.picked).toBeTruthy());
  live.actions.submitDrawing();
}

describe("drawing a step", () => {
  it("asks for the saved step, once, and shows the image on it", async () => {
    const live = await openPage();
    const [first, second] = stepsOf(live);
    live.actions.changeSteps("7", { steps: [second, first], step_kind: "timed" });
    await draw(live, 1, "image");
    // One at a time: no window opens for a step being drawn.
    live.actions.openDrawing("7", 1, "video");
    expect(live.getState().overlay).toBeNull();
    await waitFor(() => expect(asked()).toHaveLength(1));
    expect(service.called("GET", "/artifacts/7/steps/1/references")).toHaveLength(1);
    const { reference } = references[0];
    expect(asked()[0].body).toEqual({
      artifact_id: 7,
      step_index: 1,
      step_text: first.text,
      kind: "image",
      reference,
    });
    expect(stored().document.steps[1].text).toBe(first.text);
    finish(1);
    await waitFor(() => expect(stepsOf(live)[1].media).toEqual(image));
    expect(live.getState().drawings).toEqual([]);
  });

  it("follows a step moved meanwhile, and no save puts the old image back", async () => {
    stored().document.steps[0].media = old;
    const live = await openPage();
    await draw(live, 0, "image");
    await waitFor(() => expect(asked()).toHaveLength(1));
    const [first, second] = stepsOf(live);
    live.actions.changeSteps("7", { steps: [second, first], step_kind: "timed" });
    live.actions.navigate({ screen: "artifact_list" });
    await waitFor(() => expect(service.called("PUT", "/artifacts/7")).toHaveLength(1));
    const { steps } = service.called("PUT", "/artifacts/7")[0].body as { steps: object[] };
    expect(steps[1]).not.toHaveProperty("media");
    finish(1);
    await waitFor(() => expect(stepsOf(live)[1]).toMatchObject({ text: first.text, media: image }));
    expect(stepsOf(live)[0].media).toBeUndefined();
  });

  it("says why it failed, records it, and can be asked again", async () => {
    const live = await openPage();
    await draw(live, 0, "video");
    task = { ...pending, status: "failed", error: { code: "step_media_agent_failed", message: "Refused." } };
    await waitFor(() => expect(live.getState().toast?.message).toContain("Refused."));
    expect(live.getState().drawings).toEqual([]);
    await live.telemetry.flush();
    expect(service.events.at(-1)).toMatchObject({
      event: "client_error",
      event_data: { ai_request: "step_media", artifact_id: "7", task_id: "t_5" },
    });
    await draw(live, 0, "video");
    await waitFor(() => expect(asked()).toHaveLength(2));
  });

  it("waits on the page, then shows the image there and in the player", async () => {
    await openPage();
    stop!();
    render(<LiveApp />);
    const step = stored().document.steps[0].text;
    const name = text("artifact.edit.draw_image", { step });
    fireEvent.click(await screen.findByRole("button", { name }));
    // The window: the first image is picked, and nothing is asked before the user says so.
    const [first, second] = references.map(
      (one) => () => screen.getByRole<HTMLInputElement>("radio", { name: one.name }),
    );
    await waitFor(() => expect(first().checked).toBe(true));
    fireEvent.click(second());
    expect([first().checked, second().checked]).toEqual([false, true]);
    expect(asked()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: text("step_media.make_image") }));
    expect(await screen.findByRole("img", { name: text("step_media.drawing_image", { step }) })).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name }).disabled).toBe(true);
    await waitFor(() => expect(asked()[0].body).toMatchObject({ reference: references[1].reference }));
    finish(0);
    const shown = { name: text("step_media.image", { step }) };
    expect((await screen.findByRole<HTMLImageElement>("img", shown)).src).toBe(mediaUrl(image.id));
    fireEvent.click(screen.getByRole("button", { name: text("artifact.start") }));
    await screen.findByRole("button", { name: text("player.pause") });
    expect(screen.getByRole<HTMLImageElement>("img", shown).src).toBe(mediaUrl(image.id));
  });
});

describe("drawing a step of an artifact written by hand", () => {
  const copy = "/artifacts/30";
  const write = async () => {
    const live = await openPage();
    live.actions.navigate({ screen: "create_manual" });
    live.actions.editManual({ steps: [{ text: "Squats" }, { text: "Plank" }] });
    return live;
  };
  const done = () => (task = { ...pending, status: "succeeded", media: image, client_polling: null });
  const listed = (live: Live) => {
    const loaded = live.data.get("artifacts");
    return loaded.status === "ready" ? loaded.value.map(({ id }) => id) : [];
  };

  it("puts the image on the step in the form, with no title and no other page", async () => {
    const live = await write();
    const before = listed(live);
    await draw(live, 1, "image", MANUAL_ID);
    expect(live.getState()).toMatchObject({ overlay: null, screen: { screen: "create_manual" } });
    await waitFor(() => expect(asked()).toHaveLength(1));
    expect(asked()[0].body).toMatchObject({ artifact_id: 30, step_index: 1, step_text: "Plank", kind: "image" });
    await live.data.load("artifacts");
    expect(listed(live)).toEqual(before);
    done();
    await waitFor(() =>
      expect(live.getState().manual.steps).toEqual([{ text: "Squats" }, { text: "Plank", media: image }]),
    );
    expect(live.getState()).toMatchObject({ drawings: [], toast: null, screen: { screen: "create_manual" } });
    await waitFor(() => expect(service.called("DELETE", copy)).toHaveLength(1));

    live.actions.editManual({ title: "Drill" });
    live.actions.submitManual();
    await waitFor(() => expect(service.called("POST", "/artifacts")).toHaveLength(2));
    expect(service.called("POST", "/artifacts")[1].body).toMatchObject({
      title: "Drill",
      steps: [{}, { media: image }],
    });
  });

  it("leaves nothing behind when the window is closed, also before it is ready", async () => {
    const live = await write();
    live.actions.openDrawing(MANUAL_ID, 0, "image");
    live.actions.closeOverlay();
    await waitFor(() => expect(service.called("DELETE", copy)).toHaveLength(1));
    live.actions.openDrawing(MANUAL_ID, 0, "image");
    await waitFor(() => expect(live.getState().drawingDraft?.picked).toBeTruthy());
    expect(service.called("DELETE", copy)).toHaveLength(1);
    live.actions.navigate({ screen: "artifact_list" });
    await waitFor(() => expect(service.called("DELETE", copy)).toHaveLength(2));
    expect(asked()).toHaveLength(0);
  });

  it("gives the image to the artifact when it was created meanwhile", async () => {
    const live = await write();
    // Each new artifact has its own id, as in the service.
    const answers = service.override;
    service.override = (call) => {
      if (call.method === "POST" && call.path === "/artifacts" && service.called("POST", "/artifacts").length > 1) {
        const { title, steps } = call.body as Artifact["document"];
        const made = artifact(31, title);
        made.document = { ...made.document, steps };
        service.artifacts["1"] = [made, ...service.artifacts["1"]];
        return { status: 201, body: { artifact: made, repairs: [] } };
      }
      return answers(call);
    };
    await draw(live, 1, "image", MANUAL_ID);
    live.actions.editManual({ title: "Drill" });
    live.actions.submitManual();
    await waitFor(() => expect(live.getState().screen).toMatchObject({ screen: "artifact", artifact_id: "31" }));
    expect(live.getState().drawings).toMatchObject([{ artifactId: "31" }]);
    done();
    const saved = () => service.artifacts["1"].find(({ id }) => id === 31)!.document.steps;
    await waitFor(() => expect(saved()[1]).toMatchObject({ text: "Plank", media: image }));
    await waitFor(() => expect(service.called("DELETE", copy)).toHaveLength(1));
    expect(service.called("DELETE", "/artifacts/31")).toHaveLength(0);
  });

  it("has the buttons in the form, and shows the image there", async () => {
    await write();
    stop!();
    render(<LiveApp />);
    fireEvent.change(await screen.findByLabelText(text("artifact.edit.add")), { target: { value: "Plank" } });
    fireEvent.click(screen.getByRole("button", { name: text("artifact.edit.add_now") }));
    fireEvent.click(screen.getByRole("button", { name: text("artifact.edit.draw_image", { step: "Plank" }) }));
    const make = screen.getByRole<HTMLButtonElement>("button", { name: text("step_media.make_image") });
    await waitFor(() => expect(make.disabled).toBe(false));
    fireEvent.click(make);
    expect(await screen.findByRole("img", { name: text("step_media.drawing_image", { step: "Plank" }) })).toBeTruthy();
    done();
    expect(await screen.findByRole("img", { name: text("step_media.image", { step: "Plank" }) })).toBeTruthy();
    expect(screen.getByRole("heading", { name: text("create_manual.title") })).toBeTruthy();
  });
});

describe("adding an image while the coach plays", () => {
  const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
  it("waits under the window, and shows the image in the same session", async () => {
    await openPage();
    stop!();
    render(<LiveApp />);
    fireEvent.click(await screen.findByRole("button", { name: text("artifact.start") }));
    await screen.findByRole("button", { name: text("player.pause") });
    fireEvent.click(button(text("step_media.add_image")));
    expect(screen.getByText(text("player.paused"))).toBeTruthy();
    const make = button(text("step_media.make_image"));
    await waitFor(() => expect(make.disabled).toBe(false));
    fireEvent.click(make);
    const step = stored().document.steps[0].text;
    expect(await screen.findByRole("img", { name: text("step_media.drawing_image", { step }) })).toBeTruthy();
    expect(screen.queryByRole("button", { name: text("step_media.add_video") })).toBeNull();
    await waitFor(() => expect(asked()[0].body).toMatchObject({ step_index: 0, step_text: step }));
    finish(0);
    const shown = await screen.findByRole<HTMLImageElement>("img", { name: text("step_media.image", { step }) });
    expect(shown.src).toBe(mediaUrl(image.id));
    // The session goes on when the user says so.
    fireEvent.click(button(text("player.resume")));
    expect(button(text("player.pause"))).toBeTruthy();
  });

  it("holds the session only while the window is open", async () => {
    const live = await openPage();
    live.actions.startPlayer("7");
    live.actions.drawCurrentStep("video");
    expect(live.getState()).toMatchObject({ overlay: "draw_step", screen: { player_state: "paused" } });
    live.actions.closeOverlay();
    live.actions.playerCommand("resume");
    expect(live.getState()).toMatchObject({ overlay: null, screen: { player_state: "playing" } });
    await waitFor(() => expect(live.getState().drawingDraft?.picked).toBeTruthy());
    expect(asked()).toHaveLength(0);
  });
});

describe("the window to pick a reference image", () => {
  it("asks for nothing when it is closed", async () => {
    const live = await openPage();
    live.actions.openDrawing("7", 0, "image");
    await waitFor(() => expect(live.getState().drawingDraft?.picked).toBeTruthy());
    live.actions.closeOverlay();
    live.actions.submitDrawing();
    expect(live.getState().drawings).toEqual([]);
    expect(asked()).toHaveLength(0);
  });

  it("says when the images could not be read, and reads them again", async () => {
    const live = await openPage();
    const answers = service.override;
    service.override = (call) => (call.path.endsWith("/references") ? "unreachable" : answers(call));
    live.actions.openDrawing("7", 0, "image");
    await waitFor(() => expect(live.getState().drawingDraft?.error).toBeTruthy());
    live.actions.submitDrawing();
    expect(live.getState().drawings).toEqual([]);
    service.override = answers;
    live.actions.retryReferences();
    await waitFor(() => expect(live.getState().drawingDraft).toMatchObject({ error: null, picked: references[0] }));
  });
});

describe("a replay of a step's video", () => {
  const show = (passed: PassedData) => {
    const player = { screen: "player", step_text: "Plank", step_media_id: old.id, step_media_kind: old.kind };
    const state = { ...initialState(config["content/themes.json"].default), screen: player };
    const value = { mode: "replay" as const, state, actions: replayActions, api: replayApi };
    return render(
      <AppContext.Provider value={{ ...value, data: replayData(passed, state), telemetry: replayTelemetry }}>
        <AppView />
      </AppContext.Provider>,
    ).container;
  };

  it("plays what was passed in, and shows an icon without it", () => {
    const url = "data:video/mp4;base64,AA";
    expect(
      show({ media: { [old.id]: url } })
        .querySelector("video")!
        .getAttribute("src"),
    ).toBe(url);
    cleanup();
    const media = text("step_media.video", { step: "Plank" });
    const without = show({});
    expect(without.querySelector("video")).toBeNull();
    expect(screen.getByRole("img", { name: text("step_media.missing", { media }) })).toBeTruthy();
  });
});
