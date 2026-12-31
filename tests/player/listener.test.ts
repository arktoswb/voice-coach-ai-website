import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config } from "../../src/core/config";
import { createListener, type Recognition } from "../../src/player/listener";
import { createMicrophone } from "../../src/player/microphone";

vi.mock("../../src/player/microphone", () => ({ createMicrophone: vi.fn() }));

const { listening } = config["content/player.json"];
const made: FakeRecognition[] = [];

class FakeRecognition implements Recognition {
  lang = "";
  continuous = false;
  interimResults = false;
  onstart: Recognition["onstart"] = null;
  onaudiostart: Recognition["onaudiostart"] = null;
  onresult: Recognition["onresult"] = null;
  onerror: Recognition["onerror"] = null;
  onend: Recognition["onend"] = null;
  start = vi.fn();
  abort = vi.fn();
  constructor() {
    made.push(this);
  }
  hear(transcript: string, isFinal: boolean) {
    this.onresult?.({ results: [{ isFinal, 0: { transcript } }] });
  }
  fail(error: string) {
    this.onerror?.({ error });
    this.onend?.();
  }
}

const events = { onHeard: vi.fn(), onOpen: vi.fn(), onIssue: vi.fn() };
const wait = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000 + 1);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  made.length = 0;
  vi.stubGlobal("SpeechRecognition", FakeRecognition);
  vi.stubGlobal("isSecureContext", true);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function opened(): { listener: ReturnType<typeof createListener>; recognition: FakeRecognition } {
  const listener = createListener(events);
  listener.start();
  made[0].onstart!();
  return { listener, recognition: made[0] };
}

describe("listener", () => {
  it("asks for the microphone and closes it again", async () => {
    const asked = createListener(events).ask();
    expect(made[0].start).toHaveBeenCalledOnce();
    made[0].onstart!();
    await asked;
    expect(made[0].abort).toHaveBeenCalled();
    expect(events.onOpen).not.toHaveBeenCalledWith(true);
  });

  it("leaves the browser's question open when listening is stopped meanwhile", async () => {
    const listener = createListener(events);
    const asked = listener.ask();
    listener.stop();
    expect(made[0].abort).not.toHaveBeenCalled();
    made[0].onstart!();
    await asked;
    expect(made[0].abort).toHaveBeenCalled();
  });

  it.each([
    ["not-allowed", "microphone_denied"],
    ["audio-capture", "microphone_missing"],
  ])("tells %s, and listens no more", async (error, issue) => {
    const listener = createListener(events);
    const asked = listener.ask();
    made[0].fail(error);
    await asked;
    expect(events.onIssue).toHaveBeenCalledExactlyOnceWith(issue);
    listener.start();
    await wait(listening.restart_seconds);
    expect(made).toHaveLength(1);
  });

  it("tells a browser without speech recognition, and a page that is not secure", async () => {
    vi.stubGlobal("SpeechRecognition", undefined);
    await createListener(events).ask();
    expect(events.onIssue).toHaveBeenLastCalledWith("speech_recognition_unsupported");
    vi.stubGlobal("isSecureContext", false);
    await createListener(events).ask();
    expect(events.onIssue).toHaveBeenLastCalledWith("insecure_page");
  });

  it("tells an utterance once when it is whole: final, or not changed for a while", async () => {
    const { recognition } = opened();
    recognition.hear("nex", false);
    recognition.hear("next", false);
    expect(events.onHeard.mock.calls).toEqual([
      ["nex", false],
      ["next", false],
    ]);
    await wait(listening.settle_seconds);
    recognition.hear("next", true);
    expect(events.onHeard.mock.calls.slice(2)).toEqual([["next", true]]);
  });

  it("takes the same words again as no change, unless they are final", async () => {
    const { recognition } = opened();
    recognition.hear("next", false);
    await wait(listening.settle_seconds / 2);
    recognition.hear("next", false);
    await wait(listening.settle_seconds / 2);
    recognition.hear("next", false);
    expect(events.onHeard.mock.calls).toEqual([
      ["next", false],
      ["next", true],
    ]);
    recognition.hear("next step", false);
    recognition.hear("next step", true);
    expect(events.onHeard).toHaveBeenLastCalledWith("next step", true);
  });

  it("shows as open when sound is taken in, or after a wait when the browser does not tell", async () => {
    const { recognition } = opened();
    expect(events.onOpen).not.toHaveBeenCalledWith(true);
    recognition.onaudiostart!();
    expect(events.onOpen).toHaveBeenLastCalledWith(true);
    recognition.fail("no-speech");
    await wait(listening.restart_seconds);
    made[1].onstart!();
    expect(events.onOpen).toHaveBeenLastCalledWith(false);
    await wait(listening.audio_wait_seconds);
    expect(events.onOpen).toHaveBeenLastCalledWith(true);
  });

  it("keeps a short word that the browser ends on without calling it final", () => {
    const { recognition } = opened();
    recognition.hear("six", false);
    recognition.onend!();
    expect(events.onHeard.mock.calls).toEqual([
      ["six", false],
      ["six", true],
    ]);
  });

  it("tells an utterance that ends as the next begins, and joins the parts of one", () => {
    const { recognition } = opened();
    recognition.onresult!({
      results: [
        { isFinal: true, 0: { transcript: "six" } },
        { isFinal: false, 0: { transcript: " seven" } },
        { isFinal: false, 0: { transcript: " ducks" } },
      ],
    });
    expect(events.onHeard.mock.calls).toEqual([
      ["six", true],
      ["seven ducks", false],
    ]);
  });

  it("hears nothing once stopped, whatever the recognizer still says", async () => {
    const { listener, recognition } = opened();
    recognition.hear("ne", false);
    listener.stop();
    recognition.hear("next", true);
    await wait(listening.settle_seconds);
    expect(events.onHeard).toHaveBeenCalledOnce();
    expect(recognition.abort).toHaveBeenCalled();
  });

  it("goes on when the browser ends it, and gives up after errors in a row", async () => {
    const { recognition } = opened();
    recognition.fail("no-speech");
    await wait(listening.restart_seconds);
    expect(made).toHaveLength(2);
    for (let i = 0; i < listening.max_failures; i++) {
      expect(events.onIssue).not.toHaveBeenCalled();
      made.at(-1)!.fail("network");
      await wait(listening.restart_seconds);
    }
    expect(events.onIssue).toHaveBeenCalledExactlyOnceWith("speech_recognition_failed");
    expect(made).toHaveLength(1 + listening.max_failures);
  });
});

describe("listener where the recognizer takes sound from the page", () => {
  const track = { readyState: "live" } as MediaStreamTrack;
  const microphone = { open: vi.fn(), listen: vi.fn(), close: vi.fn() };

  beforeEach(() => {
    class TakesSound extends FakeRecognition {
      static available = () => {};
    }
    vi.stubGlobal("SpeechRecognition", TakesSound);
    vi.stubGlobal("AudioWorkletNode", class {});
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: vi.fn() } });
    vi.mocked(createMicrophone).mockReturnValue(microphone);
    microphone.open.mockResolvedValue(track);
  });

  it("passes it the microphone, open only while it listens", async () => {
    const listener = createListener(events);
    await listener.ask();
    expect(made).toHaveLength(0);
    expect(microphone.listen).toHaveBeenLastCalledWith(false);
    listener.start();
    expect(made[0].start).toHaveBeenCalledWith(track);
    expect(microphone.listen).toHaveBeenLastCalledWith(true);
    listener.stop();
    expect(microphone.listen).toHaveBeenLastCalledWith(false);
    listener.end();
    expect(microphone.close).toHaveBeenCalled();
  });

  it("gives the microphone back when it gives up, and asks for it again", async () => {
    const listener = createListener(events);
    await listener.ask();
    listener.start();
    microphone.close.mockClear();
    for (let i = 0; i < listening.max_failures; i++) {
      expect(microphone.close).not.toHaveBeenCalled();
      made.at(-1)!.fail("network");
      await wait(listening.restart_seconds);
    }
    expect(events.onIssue).toHaveBeenCalledExactlyOnceWith("speech_recognition_failed");
    expect(microphone.close).toHaveBeenCalledOnce();
    expect(events.onOpen).toHaveBeenLastCalledWith(false);

    const before = made.length;
    await listener.ask();
    listener.start();
    expect(microphone.open).toHaveBeenCalledTimes(2);
    expect(made).toHaveLength(before + 1);
    expect(made.at(-1)!.start).toHaveBeenCalledWith(track);
  });

  it("waits for the user's answer, and then listens if it is still wanted", async () => {
    let allow: (given: MediaStreamTrack) => void = () => {};
    microphone.open.mockReturnValue(new Promise((resolve) => (allow = resolve)));
    const listener = createListener(events);
    const asked = listener.ask();
    listener.start();
    expect(made).toHaveLength(0);
    allow(track);
    await asked;
    expect(made[0].start).toHaveBeenCalledWith(track);
  });

  it.each([
    ["NotAllowedError", "microphone_denied"],
    ["NotFoundError", "microphone_missing"],
  ])("tells %s", async (name, issue) => {
    microphone.open.mockRejectedValue(new DOMException("", name));
    await createListener(events).ask();
    expect(events.onIssue).toHaveBeenCalledExactlyOnceWith(issue);
  });

  it("lets the recognizer open the microphone when its sound cannot be had", async () => {
    microphone.open.mockRejectedValue(new Error("no worklet"));
    const asked = createListener(events).ask();
    await wait(0);
    expect(made[0].start).toHaveBeenCalledWith();
    made[0].onstart!();
    await asked;
    expect(events.onIssue).not.toHaveBeenCalled();
  });

  it("listens to nothing when it ends before the user answered", async () => {
    let allow: (given: MediaStreamTrack) => void = () => {};
    microphone.open.mockReturnValue(new Promise((resolve) => (allow = resolve)));
    const listener = createListener(events);
    const asked = listener.ask();
    listener.start();
    listener.end();
    allow(track);
    await asked;
    expect(made).toHaveLength(0);
  });
});
