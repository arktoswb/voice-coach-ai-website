// What a user asks for on top of playing: remakes, artifacts by hand, AI access, the forms, and deleting the user.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLive, type Live } from "../../src/app/live";
import { LiveApp } from "../../src/app/LiveApp";
import { EMPTY_FEEDBACK, EMPTY_MANUAL } from "../../src/app/state";
import { config } from "../../src/core/config";
import { text } from "../../src/core/text";
import type { ArtifactTask } from "../../src/data/shapes";
import { artifact, fakeService } from "./service";

let service: ReturnType<typeof fakeService>;
const speaker = { play: vi.fn(async () => undefined), stop: vi.fn(), unlock: vi.fn() };
const stops: (() => void)[] = [];
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
  service = fakeService();
});
afterEach(async () => {
  stops.splice(0).forEach((stop) => stop());
  cleanup();
  vi.useRealTimers();
  await settled();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function open(hash?: string): Live {
  if (hash !== undefined) history.replaceState(null, "", hash);
  const live = createLive(speaker);
  stops.push(live.start());
  return live;
}
/** Logged in as the first user, on the page of Yoga unless told otherwise. */
async function openPage(hash = "#/artifacts/7"): Promise<Live> {
  await open().actions.login(1);
  stops.splice(0).forEach((stop) => stop());
  const live = open(hash);
  await live.data.load("artifacts");
  return live;
}
const shown = (live: Live) => live.getState().screen;
const remake = (live: Live) => live.getState().remakes.get("7");
async function events(live: Live) {
  await live.telemetry.flush();
  return service.events;
}
const menuItem = (id: string) => config["content/user_menu.json"].items.find((item) => item.id === id)!.label;

const pending: ArtifactTask = {
  task_id: "t_9",
  status: "pending",
  prompt: "Shorter",
  artifact_id: 7,
  saved_as: null,
  artifact: null,
  error: null,
  client_polling: { interval_seconds: 0.01, give_up_after_seconds: 5 },
};
const ended = { ...pending, client_polling: null };
const replaced: ArtifactTask = {
  ...ended,
  status: "succeeded",
  saved_as: "replaced",
  artifact: artifact(7, "Short yoga"),
};
const savedAsNew: ArtifactTask = { ...replaced, saved_as: "new", artifact: artifact(20, "Trigonometry") };

describe("remaking with AI", () => {
  const ask = async (live: Live) => {
    service.task = pending;
    live.actions.editRemake("7", " Shorter ");
    live.actions.submitRemake("7");
    await waitFor(() => expect(remake(live)?.status).toBe("waiting"));
  };

  it("sends the request, waits, and shows the artifact changed", async () => {
    const live = await openPage();
    await ask(live);
    expect(service.called("POST", "/artifact-tasks/remake")[0].body).toEqual({ artifact_id: 7, prompt: "Shorter" });
    expect(shown(live)).toMatchObject({ artifact_title: "Yoga", remake_task_id: "t_9" });
    expect(location.hash).toBe("#/artifacts/7?remake_task_id=t_9");
    service.task = replaced;
    await waitFor(() => expect(shown(live).artifact_title).toBe("Short yoga"));
    expect(remake(live)).toBeUndefined();
    expect(location.hash).toBe("#/artifacts/7");
    expect(live.getState().toast?.message).toBe(text("remake.ready", { title: "Short yoga" }));
    expect((await events(live)).at(-1)).toMatchObject({
      event: "remake_shown",
      state_before: { artifact_title: "Yoga", remake_task_id: "t_9" },
      state_after: { artifact_title: "Short yoga" },
      event_data: { artifact_id: "7", saved_as: "replaced" },
    });
  });

  it("opens the new artifact when the request did not fit, and keeps the old one", async () => {
    const live = await openPage();
    await ask(live);
    service.task = savedAsNew;
    await waitFor(() => expect(shown(live)).toMatchObject({ screen: "artifact", artifact_id: "20" }));
    expect(live.data.get("artifacts")).toMatchObject({ value: [{ id: 20 }, { id: 7 }, { id: 5 }] });
    expect((await events(live)).at(-1)).toMatchObject({
      event: "remake_shown",
      state_after: { artifact_id: "20" },
      event_data: { artifact_id: "7", saved_as: "new" },
    });
  });

  it("tells a user who went elsewhere, and leaves them there", async () => {
    const live = await openPage();
    await ask(live);
    live.actions.navigate({ screen: "artifact", artifact_id: "5" });
    expect(shown(live).remake_task_id).toBeUndefined();
    service.task = savedAsNew;
    await waitFor(() => expect(live.getState().toast?.message).toContain("Trigonometry"));
    expect(shown(live)).toMatchObject({ artifact_id: "5" });
  });

  it("saves the edits made before it first", async () => {
    const live = await openPage();
    service.task = pending;
    live.actions.changeTitle("7", "Evening yoga");
    live.actions.editRemake("7", "Shorter");
    live.actions.submitRemake("7");
    await waitFor(() => expect(remake(live)?.status).toBe("waiting"));
    const order = service.calls.map(({ method, path }) => `${method} ${path}`);
    expect(order.indexOf("PUT /artifacts/7")).toBeGreaterThan(-1);
    expect(order.indexOf("PUT /artifacts/7")).toBeLessThan(order.indexOf("POST /artifact-tasks/remake"));
  });

  it("keeps the request and the artifact when it failed, and records that its box says so", async () => {
    const live = await openPage();
    await ask(live);
    service.task = { ...ended, status: "failed", error: { code: "artifact_no_steps", message: "Nothing playable." } };
    await waitFor(() => expect(remake(live)?.status).toBe("failed"));
    expect(remake(live)).toMatchObject({ prompt: "Shorter", error: expect.stringContaining("Nothing playable.") });
    expect(live.getState().toast).toBeNull();
    expect(shown(live).artifact_title).toBe("Yoga");
    expect((await events(live)).at(-1)).toMatchObject({
      event: "client_error",
      event_data: { error_code: "artifact_no_steps", ai_request: "remake", artifact_id: "7", task_id: "t_9" },
    });
  });

  it("records which remake failed also when the user is elsewhere", async () => {
    const live = await openPage();
    await ask(live);
    live.actions.navigate({ screen: "artifact_list" });
    service.task = { ...ended, status: "failed", error: { code: "artifact_no_steps", message: "Nothing playable." } };
    await waitFor(() => expect(live.getState().toast?.kind).toBe("error"));
    expect(remake(live)?.status).toBe("failed");
    expect((await events(live)).at(-1)).toMatchObject({
      event: "client_error",
      state_before: { screen: "artifact_list" },
      event_data: { ai_request: "remake", artifact_id: "7", task_id: "t_9" },
    });
  });

  it("goes on after a refresh, but not with another artifact's task", async () => {
    service.task = pending;
    const live = await openPage("#/artifacts/7?remake_task_id=t_9");
    await waitFor(() => expect(remake(live)?.prompt).toBe("Shorter"));
    service.task = replaced;
    await waitFor(() => expect(shown(live).artifact_title).toBe("Short yoga"));
    service.task = pending;
    const other = await openPage("#/artifacts/5?remake_task_id=t_9");
    await waitFor(() => expect(other.getState().remakes.size).toBe(0));
    expect(location.hash).toBe("#/artifacts/5");
  });

  describe("back to a page whose URL names a remake", () => {
    const back = (hash: string) => {
      history.pushState(null, "", hash);
      window.dispatchEvent(new PopStateEvent("popstate"));
    };
    const pages = [
      "#/artifacts/7?remake_task_id=t_9",
      "#/settings?over=" + encodeURIComponent("/artifacts/7?remake_task_id=t_9"),
    ];

    it.each(pages)("goes on with one that still runs, at %s", async (hash) => {
      // As after a refresh on the list: nothing knows of the remake.
      service.task = pending;
      const live = await openPage("#/artifacts");
      expect(live.getState().remakes.size).toBe(0);
      back(hash);
      await waitFor(() => expect(remake(live)).toMatchObject({ prompt: "Shorter", taskId: "t_9", status: "waiting" }));
      expect(location.hash).toBe(hash);
      service.task = replaced;
      await waitFor(() => expect(live.getState().toast?.message).toBe(text("remake.ready", { title: "Short yoga" })));
      expect(remake(live)).toBeUndefined();
    });

    it("stays on the page, and tells nothing again, when it ended while the user was elsewhere", async () => {
      const live = await openPage();
      await ask(live);
      live.actions.navigate({ screen: "artifact_list" });
      service.task = savedAsNew;
      await waitFor(() => expect(live.getState().toast?.message).toContain("Trigonometry"));
      live.actions.dismissToast();
      back(pages[0]);
      await waitFor(() => expect(service.called("GET", "/artifact-tasks/t_9").length).toBeGreaterThan(1));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(shown(live)).toMatchObject({ screen: "artifact", artifact_id: "7" });
      expect(live.getState().toast).toBeNull();
      expect(remake(live)).toBeUndefined();
      await events(live);
      expect(service.names().filter((name) => name === "remake_shown")).toHaveLength(1);
    });
  });

  it("says that an earlier request still runs, and shows it", async () => {
    const live = await openPage();
    service.task = { ...pending, prompt: "Longer" };
    live.actions.editRemake("7", "Shorter");
    live.actions.submitRemake("7");
    await waitFor(() => expect(remake(live)).toMatchObject({ prompt: "Longer", status: "waiting" }));
    expect(live.getState().toast?.message).toBe(text("remake.earlier"));
  });

  it("locks the artifact and shows that it waits, on the page", async () => {
    service.artifacts["1"][0].document.remake_placeholders = ["Add a stretch"];
    await openPage();
    render(<LiveApp />);
    const box = await screen.findByLabelText<HTMLTextAreaElement>(text("remake.label"));
    // Written letter by letter, so it starts with what the artifact suggests.
    await waitFor(() => expect(box.placeholder).toBe("Ad"), { timeout: 3000, interval: 5 });
    service.task = pending;
    fireEvent.change(box, { target: { value: "Shorter" } });
    fireEvent.click(screen.getByRole("button", { name: text("remake.submit") }));
    expect(await screen.findByText(text("remake.waiting"))).toBeTruthy();
    const edit = screen.getByRole<HTMLButtonElement>("button", { name: text("artifact.title.edit") });
    expect(edit.disabled).toBe(true);
    expect(screen.getByLabelText(text("artifact.edit.add")).closest("fieldset")!.disabled).toBe(true);
    service.task = replaced;
    expect(await screen.findByRole("heading", { name: "Short yoga" })).toBeTruthy();
    expect(screen.getByLabelText(text("artifact.edit.add")).closest("fieldset")!.disabled).toBe(false);
  });
});

describe("playing an artifact while AI remakes it", () => {
  it("plays, and locks shuffle, random and repeat until the remake is done", async () => {
    await openPage();
    render(<LiveApp />);
    fireEvent.change(await screen.findByLabelText(text("remake.label")), { target: { value: "Shorter" } });
    service.task = pending;
    fireEvent.click(screen.getByRole("button", { name: text("remake.submit") }));
    await screen.findByText(text("remake.waiting"));
    fireEvent.click(screen.getByRole("button", { name: text("artifact.start") }));
    const toggle = () => screen.getByRole<HTMLButtonElement>("button", { name: text("player.shuffle") });
    await waitFor(() => expect(toggle().disabled).toBe(true));
    expect(screen.getByText(text("player.playlist_locked"))).toBeTruthy();
    service.task = replaced;
    await waitFor(() => expect(toggle().disabled).toBe(false));
    expect(screen.queryByText(text("player.playlist_locked"))).toBeNull();
  });

  it("saves no edit meanwhile, from the player or the page", async () => {
    const live = await openPage();
    service.task = pending;
    live.actions.editRemake("7", "Shorter");
    live.actions.submitRemake("7");
    await waitFor(() => expect(remake(live)?.status).toBe("waiting"));
    live.actions.changePlaylist({ shuffle: true });
    live.actions.changeTitle("7", "Late");
    live.actions.changeSteps("7", { steps: [{ text: "Late" }], step_kind: "unmeasured" });
    live.actions.startPlayer("7");
    const { shuffle } = shown(live);
    live.actions.changePlaylist({ shuffle: !shuffle });
    expect(shown(live)).toMatchObject({ screen: "player", shuffle });
    live.actions.closeSession();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(service.called("PUT", "/artifacts/7")).toHaveLength(0);
    expect(shown(live).artifact_title).toBe("Yoga");
    // Another artifact is not locked.
    live.actions.changeTitle("5", "Other");
    live.actions.navigate({ screen: "artifact_list" });
    await waitFor(() => expect(service.called("PUT", "/artifacts/5")).toHaveLength(1));
  });
});

describe("the suggestions in the remake box", () => {
  it("take turns, and give way to what the user writes", async () => {
    const all = ["One more", "Two more"];
    service.artifacts["1"][0].document.remake_placeholders = all;
    await openPage();
    render(<LiveApp />);
    const box = await screen.findByLabelText<HTMLTextAreaElement>(text("remake.label"));
    stops.splice(0).forEach((stop) => stop());
    // Each letter's timer starts only once the one before was drawn.
    vi.useFakeTimers();
    fireEvent.change(box, { target: { value: "x" } });
    fireEvent.change(box, { target: { value: "" } });
    const seen = new Set<string>();
    const { start_ms, type_ms, erase_ms, shown_ms, between_ms } = config["content/ai_requests.json"].suggestions;
    const step = Math.min(start_ms, type_ms, erase_ms, shown_ms, between_ms);
    const round = start_ms + 2 * (shown_ms + between_ms + 10 * (type_ms + erase_ms));
    for (let at = 0; at < round; at += step) {
      act(() => void vi.advanceTimersByTime(step));
      seen.add(box.placeholder);
    }
    expect([...seen]).toEqual(expect.arrayContaining(all));
  });
});

describe("editing the title and AI access", () => {
  it("renames the artifact in place", async () => {
    await openPage();
    render(<LiveApp />);
    fireEvent.click(await screen.findByRole("button", { name: text("artifact.title.edit") }));
    let field = screen.getByLabelText(text("artifact.title.label"));
    fireEvent.change(field, { target: { value: "Dropped" } });
    fireEvent.keyDown(field, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: text("artifact.title.edit") }));
    field = screen.getByLabelText(text("artifact.title.label"));
    fireEvent.change(field, { target: { value: "  Evening   yoga " } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(screen.getByRole("heading", { name: "Evening yoga" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: text("artifact.to_list") }));
    await waitFor(() => expect(service.artifacts["1"][0].document.title).toBe("Evening yoga"));
    expect(service.called("PUT", "/artifacts/7")).toHaveLength(1);
  });

  it("changes the description in place, takes it away, and adds one again", async () => {
    await openPage();
    render(<LiveApp />);
    const stored = () => service.artifacts["1"][0].document.description;
    const before = stored();
    const write = (value: string, key: string) => {
      const field = screen.getByLabelText(text("artifact.description.label"));
      fireEvent.change(field, { target: { value } });
      fireEvent.keyDown(field, { key });
    };
    const edit = text("artifact.description.edit");
    fireEvent.click(await screen.findByRole("button", { name: edit }));
    write("Dropped", "Escape");
    expect(screen.getByText(before)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: edit }));
    write("  Slow \n and calm ", "Enter");
    expect(screen.getByText("Slow and calm")).toBeTruthy();
    await waitFor(() => expect(stored()).toBe("Slow and calm"), { timeout: 3000 });
    expect(service.artifacts["1"][0].document.title).toBe("Yoga");

    fireEvent.click(screen.getByRole("button", { name: edit }));
    write("", "Enter");
    fireEvent.click(screen.getByRole("button", { name: text("artifact.description.add") }));
    write("New", "Enter");
    expect(screen.getByText("New")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: text("artifact.to_list") }));
    await waitFor(() => expect(stored()).toBe("New"));
  });

  it("turns AI access off with its own call, and leaves the content alone", async () => {
    const live = await openPage();
    live.actions.setAiAccess("7", false);
    expect(shown(live).ai_can_read).toBe(false);
    await waitFor(() => expect(service.artifacts["1"][0].document.ai_can_read).toBe(false));
    expect(service.called("PUT", "/artifacts/7/ai-access")[0].body).toEqual({ ai_can_read: false });
    expect(service.called("PUT", "/artifacts/7")).toHaveLength(0);
  });

  it("turns it in the list too, and back when it was not saved", async () => {
    await openPage("#/artifacts");
    render(<LiveApp />);
    const ofYoga = () => screen.getByRole("switch", { name: text("artifact_list.ai_access_of", { title: "Yoga" }) });
    await screen.findByRole("button", { name: text("artifact_list.open", { title: "Yoga" }) });
    expect(ofYoga().getAttribute("aria-checked")).toBe("true");
    fireEvent.click(ofYoga());
    expect(ofYoga().getAttribute("aria-checked")).toBe("false");
    await waitFor(() => expect(service.artifacts["1"][0].document.ai_can_read).toBe(false));
    expect(service.artifacts["1"][1].document.ai_can_read).toBe(true);
    expect(location.hash).toBe("#/artifacts");
    service.override = ({ method }) => (method === "PUT" ? "unreachable" : undefined);
    fireEvent.click(ofYoga());
    expect(ofYoga().getAttribute("aria-checked")).toBe("true");
    await waitFor(() => expect(ofYoga().getAttribute("aria-checked")).toBe("false"));
  });

  it("saves it together with an edit that was waiting, also when the page closes", async () => {
    const live = await openPage();
    live.actions.changeTitle("7", "First");
    live.actions.setAiAccess("7", false);
    await waitFor(() =>
      expect(service.artifacts["1"][0].document).toMatchObject({ title: "First", ai_can_read: false }),
    );
    live.actions.setAiAccess("7", true);
    live.actions.changeTitle("7", "Second");
    window.dispatchEvent(new Event("pagehide"));
    await waitFor(() =>
      expect(service.artifacts["1"][0].document).toMatchObject({ title: "Second", ai_can_read: true }),
    );
    await waitFor(() => expect(shown(live)).toMatchObject({ artifact_title: "Second", ai_can_read: true }));
  });

  it("turns back when it was not saved", async () => {
    const live = await openPage();
    service.override = ({ method }) => (method === "PUT" ? "unreachable" : undefined);
    live.actions.setAiAccess("7", false);
    await waitFor(() => expect(live.getState().toast?.kind).toBe("error"));
    expect(shown(live).ai_can_read).toBe(true);
  });

  it("keeps the access that was saved when the edit after it was not", async () => {
    const live = await openPage();
    service.override = ({ method, path }) => (method === "PUT" && path === "/artifacts/7" ? "unreachable" : undefined);
    live.actions.changeTitle("7", "Lost");
    live.actions.setAiAccess("7", false);
    await waitFor(() => expect(live.getState().toast?.kind).toBe("error"));
    expect(shown(live)).toMatchObject({ artifact_title: "Yoga", ai_can_read: false });
  });
});

describe("creating by hand", () => {
  const quizSwitch = () => screen.getByRole("switch", { name: new RegExp(text("create_manual.quiz.title")) });
  const addStep = (words: string, label = text("artifact.edit.add")) => {
    fireEvent.change(screen.getByLabelText(label), { target: { value: words } });
    fireEvent.click(screen.getByRole("button", { name: text("artifact.edit.add_now") }));
  };

  it("makes an artifact of a title and steps, with a time chosen before there are any, and opens it", async () => {
    render(<LiveApp />);
    fireEvent.click(await screen.findByRole("button", { name: "Anna" }));
    fireEvent.click(await screen.findByRole("button", { name: text("artifact_list.create_manual") }));
    const submit = () => screen.getByRole<HTMLButtonElement>("button", { name: text("create_manual.submit") });
    fireEvent.change(screen.getByLabelText(text("create_manual.name")), { target: { value: " Drill " } });
    expect(submit().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: text("artifact.measure.timed") }));
    addStep("Squats");
    addStep("Rest");
    fireEvent.click(submit());
    expect(await screen.findByRole("heading", { name: "Drill" })).toBeTruthy();
    const { seconds } = config["content/artifact_editing.json"].defaults;
    expect(service.called("POST", "/artifacts")[0].body).toEqual({
      title: "Drill",
      step_kind: "timed",
      steps: [
        { text: "Squats", seconds },
        { text: "Rest", seconds },
      ],
    });
    expect(location.hash).toBe("#/artifacts/30");
  });

  it("takes a quiz with no mouse from its first question, and sends the answers", async () => {
    await openPage("#/create/by-hand");
    render(<LiveApp />);
    const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
    const add = text("artifact.edit.add_question");
    const answer = text("artifact.edit.answer");
    fireEvent.click(quizSwitch());
    const quiz = [
      { text: "Two plus two?", answer: "4" },
      { text: "Three plus three?", answer: "6" },
    ];
    for (const question of quiz) {
      fireEvent.change(field(add), { target: { value: question.text } });
      fireEvent.submit(field(add).form!);
      expect(document.activeElement).toBe(field(answer));
      fireEvent.change(field(answer), { target: { value: question.answer } });
      fireEvent.keyDown(field(answer), { key: "Enter" });
      expect(document.activeElement).toBe(field(add));
      expect(screen.getByText(text("artifact.answer", { answer: question.answer }))).toBeTruthy();
    }
    fireEvent.change(field(text("create_manual.name")), { target: { value: "Sums" } });
    fireEvent.click(screen.getByRole("button", { name: text("create_manual.submit") }));
    await waitFor(() => expect(service.called("POST", "/artifacts")).toHaveLength(1));
    expect(service.called("POST", "/artifacts")[0].body).toMatchObject({ steps: quiz });
  });

  it("asks for no answers when it is no quiz, sends none, and has them again when it is one after all", async () => {
    const live = await openPage("#/create/by-hand");
    live.actions.editManual({ title: "Sums", quiz: true, steps: [{ text: "One plus one?", answer: "2" }] });
    live.actions.editManual({ quiz: false });
    expect(live.getState().manual.steps[0].answer).toBe("2");
    live.actions.submitManual();
    await waitFor(() => expect(service.called("POST", "/artifacts")).toHaveLength(1));
    expect(service.called("POST", "/artifacts")[0].body).toMatchObject({ steps: [{ text: "One plus one?" }] });
    expect(JSON.stringify(service.called("POST", "/artifacts")[0].body)).not.toContain("answer");

    history.replaceState(null, "", "#/create/by-hand");
    render(<LiveApp />);
    addStep("Squats");
    fireEvent.click(screen.getByRole("button", { name: text("artifact.edit.rename", { step: "Squats" }) }));
    expect(screen.queryByLabelText(text("artifact.edit.answer"))).toBeNull();
  });

  it("leaves the focus where the user puts it when they leave an answer", async () => {
    await openPage("#/create/by-hand");
    render(<LiveApp />);
    fireEvent.click(quizSwitch());
    addStep("Two plus two?", text("artifact.edit.add_question"));
    const title = screen.getByLabelText(text("create_manual.name"));
    act(() => title.focus());
    expect(screen.queryByLabelText(text("artifact.edit.answer"))).toBeNull();
    expect(document.activeElement).toBe(title);
  });

  it("keeps what was written when it was not created, and for the next visit", async () => {
    const live = await openPage("#/create/by-hand");
    live.actions.editManual({ title: "Drill", steps: [{ text: "One" }] });
    service.override = ({ path }) => (path === "/artifacts" ? "unreachable" : undefined);
    live.actions.submitManual();
    await waitFor(() => expect(live.getState().manual.error).not.toBeNull());
    expect(live.getState().toast).toBeNull();
    expect((await events(live)).at(-1)).toMatchObject({ event: "client_error", event_data: { form: "create_manual" } });
    live.actions.navigate({ screen: "artifact_list" });
    expect(live.getState().manual).toMatchObject({ title: "Drill", steps: [{ text: "One" }], saving: false });
    service.override = () => undefined;
    live.actions.logout();
    expect(live.getState().manual).toEqual(EMPTY_MANUAL);
  });
});

describe("the forms", () => {
  const turnForms = (value: string | undefined) => vi.stubEnv(config["content/feedback.json"].enabled_by, value);
  beforeEach(() => void turnForms("true"));

  it.each([undefined, "", "false"])(
    "are off when the environment value is %j: no menu rows, no routes",
    async (value) => {
      turnForms(value);
      const live = await openPage(`#/contact?over=${encodeURIComponent("/artifacts/7")}`);
      expect(shown(live).screen).toBe(config["system/routes.json"].home);
      render(<LiveApp />);
      fireEvent.click(screen.getByRole("button", { name: text("header.open_menu") }));
      expect(screen.getByRole("button", { name: menuItem("settings") })).toBeTruthy();
      for (const id of ["feature_request", "contact_message"])
        expect(screen.queryByRole("button", { name: menuItem(id) })).toBeNull();
    },
  );

  it("open by URL when they are on", async () => {
    const live = await openPage(`#/contact?over=${encodeURIComponent("/artifacts/7")}`);
    expect(shown(live).screen).toBe("contact_message");
  });

  it("sends a contact message without a login, and opens empty the next time", async () => {
    render(<LiveApp />);
    const openForm = () => {
      fireEvent.click(screen.getByRole("button", { name: text("header.open_menu") }));
      expect(screen.queryByRole("button", { name: menuItem("feature_request") })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: menuItem("contact_message") }));
    };
    openForm();
    fireEvent.change(await screen.findByLabelText(text("contact_message.email")), { target: { value: "a@b.example" } });
    fireEvent.change(screen.getByLabelText(text("contact_message.message")), { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: text("contact_message.submit") }));
    expect(await screen.findByText(text("contact_message.sent"))).toBeTruthy();
    expect(service.called("POST", "/contact-messages")[0]).toMatchObject({
      token: null,
      body: { email: "a@b.example", message: "Hello" },
    });
    // The menu behind it may still be closing, with a button of the same name.
    const form = within(screen.getByRole("dialog", { name: text("contact_message.title") }));
    fireEvent.click(form.getAllByRole("button", { name: text("common.close") })[0]);
    expect(location.hash).toBe("#/login");
    openForm();
    expect(screen.getByLabelText<HTMLTextAreaElement>(text("contact_message.message")).value).toBe("");
  });

  it("sends a feature request over the page it was opened from", async () => {
    const live = await openPage();
    live.actions.navigate({ screen: "feature_request" });
    expect(live.getState().previousScreen).toMatchObject({ screen: "artifact", artifact_id: "7" });
    live.actions.editFeedback("feature_request", { message: "A timer" });
    live.actions.submitFeedback("feature_request");
    await waitFor(() => expect(live.getState().feedback.feature_request.status).toBe("sent"));
    expect(service.called("POST", "/feature-requests")[0]).toMatchObject({ token: "1", body: { message: "A timer" } });
    live.actions.back();
    expect(shown(live)).toMatchObject({ screen: "artifact", artifact_id: "7" });
  });

  it("keeps the text when it was not sent", async () => {
    const live = await openPage();
    live.actions.navigate({ screen: "feature_request" });
    live.actions.editFeedback("feature_request", { message: "A timer" });
    service.override = ({ path }) => (path === "/feature-requests" ? "unreachable" : undefined);
    live.actions.submitFeedback("feature_request");
    await waitFor(() => expect(live.getState().feedback.feature_request.error).not.toBeNull());
    expect(live.getState().toast).toBeNull();
    expect((await events(live)).at(-1)).toMatchObject({
      event: "client_error",
      event_data: { form: "feature_request" },
    });
    expect(live.getState().feedback.feature_request).toMatchObject({ message: "A timer", status: "draft" });
    service.override = () => undefined;
    live.actions.logout();
    expect(live.getState().feedback.feature_request).toEqual(EMPTY_FEEDBACK);
  });
});

describe("deleting the user", () => {
  it("asks first, then leaves for a login without them, and sends nothing of theirs after", async () => {
    render(<LiveApp />);
    fireEvent.click(await screen.findByRole("button", { name: "Anna" }));
    await screen.findByText("Yoga");
    fireEvent.click(screen.getByRole("button", { name: text("header.open_menu") }));
    fireEvent.click(screen.getByRole("button", { name: menuItem("delete_user") }));
    expect(screen.getByText(text("delete_dialog.user_message", { name: "Anna" }))).toBeTruthy();
    expect(service.called("DELETE", "/users/me")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: text("common.delete") }));
    expect(await screen.findByText(text("delete_user.done", { name: "Anna" }))).toBeTruthy();
    expect(service.called("DELETE", "/users/me")[0].token).toBe("1");
    expect(location.hash).toBe("#/login");
    expect(await screen.findByRole("button", { name: "Ben" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Anna" })).toBeNull();
    window.dispatchEvent(new Event("pagehide"));
    await settled();
    const deleted = service.calls.findIndex(({ method, path }) => method === "DELETE" && path === "/users/me");
    const after = service.calls.slice(deleted + 1);
    expect(after.filter(({ token }) => token === "1")).toEqual([]);
    const late = after
      .filter(({ path }) => path === "/telemetry/events")
      .flatMap(({ body }) => (body as { events: { user_id: string | null }[] }).events);
    expect(late.length).toBeGreaterThan(0);
    expect(late.every((event) => event.user_id === null)).toBe(true);
  });

  it("never sends events of theirs that could not be sent before", async () => {
    const live = await openPage();
    await live.telemetry.flush();
    live.actions.navigate({ screen: "session_log" });
    service.override = ({ path }) => (path === "/telemetry/events" ? "unreachable" : undefined);
    live.actions.askDelete({ kind: "user", id: "1", title: "Anna" });
    live.actions.confirmDelete();
    await waitFor(() => expect(shown(live).screen).toBe("login"));
    service.override = () => undefined;
    const before = service.events.length;
    await live.telemetry.flush();
    const late = service.events.slice(before) as unknown as { user_id: string | null }[];
    expect(late.length).toBeGreaterThan(0);
    expect(late.every((event) => event.user_id === null)).toBe(true);
  });

  it("stops a save under way, which had read the artifact and not written it yet", async () => {
    const live = await openPage();
    let release = () => {};
    // Read before the user was deleted, and answered after.
    const held = new Promise<{ status: number; body: unknown }>(
      (resolve) => (release = () => resolve({ status: 200, body: artifact(7, "Yoga") })),
    );
    service.override = ({ method, path }) => (method === "GET" && path === "/artifacts/7" ? held : undefined);
    live.actions.changeTitle("7", "Late");
    live.actions.navigate({ screen: "settings" });
    await waitFor(() => expect(service.called("GET", "/artifacts/7")).toHaveLength(1));
    live.actions.askDelete({ kind: "user", id: "1", title: "Anna" });
    live.actions.confirmDelete();
    await waitFor(() => expect(shown(live).screen).toBe("login"));
    release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(service.called("PUT", "/artifacts/7")).toHaveLength(0);
  });

  it("says they are deleted also when another call learns first that the login is over", async () => {
    const live = await openPage();
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    service.override = (call) => {
      if (call.method === "DELETE") return held.then(() => ({ status: 204, body: null }));
      if (call.token === "1" && service.called("DELETE", "/users/me").length > 0)
        return { status: 401, body: { error: { code: "not_logged_in", message: "Log in." } } };
      return undefined;
    };
    live.actions.askDelete({ kind: "user", id: "1", title: "Anna" });
    live.actions.confirmDelete();
    await waitFor(() => expect(service.called("DELETE", "/users/me")).toHaveLength(1));
    live.actions.setAiAccess("7", false);
    live.actions.navigate({ screen: "settings" });
    await waitFor(() => expect(service.called("PUT", "/artifacts/7/ai-access")).toHaveLength(1));
    await settled();
    expect(shown(live).screen).toBe("settings");
    release();
    await waitFor(() => expect(shown(live).screen).toBe("login"));
    expect(live.getState().toast?.message).toBe(text("delete_user.done", { name: "Anna" }));
  });

  it("ends a session under the settings without saving it", async () => {
    const live = await openPage();
    live.actions.startPlayer("7");
    live.actions.navigate({ screen: "settings" });
    live.actions.askDelete({ kind: "user", id: "1", title: "Anna" });
    live.actions.confirmDelete();
    await waitFor(() => expect(shown(live).screen).toBe("login"));
    expect(service.called("POST", "/session-log")).toHaveLength(0);
  });

  it("stays when the service did not delete them, and deletes them on the next try", async () => {
    const live = await openPage();
    const ask = () => {
      live.actions.askDelete({ kind: "user", id: "1", title: "Anna" });
      live.actions.confirmDelete();
    };
    service.override = ({ method }) => (method === "DELETE" ? "unreachable" : undefined);
    ask();
    await waitFor(() => expect(live.getState().toast?.kind).toBe("error"));
    expect(live.getState()).toMatchObject({ userId: "1", deletingUser: false });
    expect(shown(live).screen).toBe("artifact");
    service.override = () => undefined;
    ask();
    await waitFor(() => expect(shown(live).screen).toBe("login"));
  });

  it("ends the login when they were deleted already, as in another tab", async () => {
    const live = await openPage();
    service.users = service.users.filter(({ id }) => id !== 1);
    live.actions.askDelete({ kind: "user", id: "1", title: "Anna" });
    live.actions.confirmDelete();
    await waitFor(() => expect(shown(live).screen).toBe("login"));
    expect(live.getState()).toMatchObject({ userId: null, deletingUser: false });
  });
});
