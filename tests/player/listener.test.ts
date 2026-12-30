import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config } from "../../src/core/config";
import { createListener, type Recognition } from "../../src/player/listener";

const { listening } = config["content/player.json"];
const made: FakeRecognition[] = [];

class FakeRecognition implements Recognition {
  lang = "";
  continuous = false;
  interimResults = false;
  onstart: Recognition["onstart"] = null;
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
