import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioBlockedError, createSpeaker } from "../../src/core/audio";
import { config } from "../../src/core/config";

const bytes = new ArrayBuffer(1);
const source = { connect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null as (() => void) | null };
const decode = vi.fn();
const resume = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  decode.mockResolvedValue({});
  resume.mockResolvedValue(undefined);
  vi.stubGlobal(
    "AudioContext",
    class {
      resume = resume;
      decodeAudioData = decode;
      createBufferSource = () => source;
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
/** Fails at once, rather than by the test's timeout, when a play is still pending. */
const ended = (play: Promise<void>) =>
  Promise.race([
    play.then(() => "ended"),
    settled()
      .then(() => settled())
      .then(() => "pending"),
  ]);

describe("speaker", () => {
  it("plays until the sound ends", async () => {
    const onStart = vi.fn();
    const play = createSpeaker().play(async () => bytes, onStart);
    expect(await ended(play)).toBe("pending");
    expect(onStart).toHaveBeenCalledOnce();
    source.onended!();
    expect(await ended(play)).toBe("ended");
  });

  it.each(["read", "decoded"])(
    "ends at once when stopped while the sound is being %s, and never starts it",
    async (phase) => {
      let finish = () => {};
      const slow = <T>(value: T) => new Promise<T>((resolve) => (finish = () => resolve(value)));
      if (phase === "decoded") decode.mockReturnValue(slow({}));
      const speaker = createSpeaker();
      const onStart = vi.fn();
      const play = speaker.play(() => (phase === "read" ? slow(bytes) : Promise.resolve(bytes)), onStart);
      await settled();
      speaker.stop();
      expect(await ended(play)).toBe("ended");
      finish();
      await settled();
      expect(source.start).not.toHaveBeenCalled();
      expect(onStart).not.toHaveBeenCalled();
    },
  );

  it("stops a sound that plays", async () => {
    const speaker = createSpeaker();
    const play = speaker.play(async () => bytes, vi.fn());
    await settled();
    speaker.stop();
    expect(await ended(play)).toBe("ended");
    expect(source.stop).toHaveBeenCalledOnce();
  });

  it("says the browser blocked a sound that it does not start", async () => {
    vi.useFakeTimers();
    resume.mockReturnValue(new Promise(() => {}));
    const play = createSpeaker().play(async () => bytes, vi.fn());
    const refused = expect(play).rejects.toBeInstanceOf(AudioBlockedError);
    await vi.advanceTimersByTimeAsync(config["content/player.json"].speech.audio_start_seconds * 1000);
    await refused;
    vi.useRealTimers();
  });

  it("reports a sound that cannot be read, but not once it was stopped", async () => {
    const speaker = createSpeaker();
    await expect(speaker.play(() => Promise.reject(new Error("no sound")), vi.fn())).rejects.toThrow("no sound");
    let fail = () => {};
    const play = speaker.play(() => new Promise((_, reject) => (fail = () => reject(new Error("late")))), vi.fn());
    speaker.stop();
    fail();
    expect(await ended(play)).toBe("ended");
  });
});
