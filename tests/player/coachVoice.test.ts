import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../../src/core/api";
import { AudioBlockedError } from "../../src/core/audio";
import { config } from "../../src/core/config";
import { createCoachVoice } from "../../src/player/coachVoice";

const { speech } = config["content/player.json"];
const raw = vi.fn();
const onIssue = vi.fn();
let voiceId = "v1";
let stopPlay = () => {};
const speaker = {
  unlock: vi.fn(),
  stop: vi.fn(() => stopPlay()),
  play: vi.fn((read: () => Promise<ArrayBuffer>, onStart: () => void) =>
    Promise.race([read().then(onStart), new Promise<void>((resolve) => (stopPlay = resolve))]),
  ),
};
const voice = () =>
  createCoachVoice({ api: { raw, json: vi.fn() } as unknown as Api, speaker, voiceId: () => voiceId, onIssue });

beforeEach(() => {
  vi.clearAllMocks();
  voiceId = "v1";
  raw.mockImplementation(async () => new Response("sound"));
});
afterEach(() => void vi.useRealTimers());

describe("coach voice", () => {
  it("speaks a line fetched ahead with no other call, in the user's voice", async () => {
    const coach = voice();
    coach.prepare(["one", "two"]);
    await vi.waitFor(() => expect(raw).toHaveBeenCalledTimes(2));
    await coach.say("two");
    await coach.say("two");
    expect(raw).toHaveBeenCalledTimes(2);
    expect(raw).toHaveBeenLastCalledWith("/speech", { method: "POST", body: { text: "two", voice_id: "v1" } });
    voiceId = "v2";
    await coach.say("two");
    expect(raw.mock.lastCall![1].body).toEqual({ text: "two", voice_id: "v2" });
  });

  it("asks again for a line that failed", async () => {
    const coach = voice();
    raw.mockRejectedValueOnce(new ApiError(502, "speech_provider_failed", "x"));
    await coach.say("one");
    expect(onIssue).toHaveBeenLastCalledWith("speech_audio_failed");
    await coach.say("one");
    expect(onIssue).toHaveBeenLastCalledWith(null);
  });

  it("asks no more once the service has no voice, until told to try again", async () => {
    const coach = voice();
    raw.mockRejectedValueOnce(new ApiError(503, "speech_unavailable", "x"));
    await coach.say("one");
    await coach.say("two");
    expect(raw).toHaveBeenCalledOnce();
    coach.retry();
    await coach.say("two");
    expect(onIssue).toHaveBeenLastCalledWith(null);
  });

  it("tells sound the browser blocked from sound that failed", async () => {
    speaker.play.mockRejectedValueOnce(new AudioBlockedError());
    await voice().say("one");
    expect(onIssue).toHaveBeenLastCalledWith("audio_autoplay_blocked");
  });

  it("does not hold a step up for a line that does not come", async () => {
    vi.useFakeTimers();
    raw.mockReturnValue(new Promise(() => {}));
    const said = voice().say("one");
    await vi.advanceTimersByTimeAsync(speech.max_wait_seconds * 1000);
    await said;
    expect(onIssue).toHaveBeenLastCalledWith("speech_audio_failed");
  });
});
