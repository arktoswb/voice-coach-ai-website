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
    expect(raw).toHaveBeenLastCalledWith(
      "/speech",
      expect.objectContaining({ method: "POST", body: { text: "two", voice_id: "v1" } }),
    );
    voiceId = "v2";
    await coach.say("two");
    expect(raw.mock.lastCall![1].body).toEqual({ text: "two", voice_id: "v2" });
  });

  it("fetches ahead only the newest lines, also while it speaks or is stopped, and none after an empty list", async () => {
    const answers: (() => void)[] = [];
    raw.mockImplementation(() => new Promise((resolve) => answers.push(() => resolve(new Response("sound")))));
    const asked = () => raw.mock.calls.map(([, request]) => request.body.text);
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    const coach = voice();
    coach.prepare(["one", "two"]);
    coach.prepare(["three", "four", "five"]);
    answers.forEach((answer) => answer());
    void coach.say("three");
    coach.stop();
    await settle();
    expect(asked()).toEqual(["one", "three", "four"]);
    coach.prepare([]);
    answers.forEach((answer) => answer());
    await settle();
    expect(asked()).toEqual(["one", "three", "four"]);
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

  /** A line given up on, whose request is still out: how to end that request, and whether it was cancelled. */
  async function lateLine() {
    vi.useFakeTimers();
    let answer = () => {};
    let fail = () => {};
    raw.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          answer = () => resolve(new Response("sound"));
          fail = () => reject(new ApiError(0, "timeout", "x"));
        }),
    );
    const coach = voice();
    const said = coach.say("one");
    await vi.advanceTimersByTimeAsync(speech.max_wait_seconds * 1000);
    await said;
    const signal: AbortSignal = raw.mock.calls[0][1].signal;
    return { coach, answer, fail, cancelled: () => signal.aborted };
  }

  it("asks anew for a line that is still out when it is said again, and keeps the new one", async () => {
    const { coach, fail, cancelled } = await lateLine();
    expect(cancelled()).toBe(false);
    await coach.say("one");
    expect(onIssue).toHaveBeenLastCalledWith(null);
    expect(cancelled()).toBe(true);
    fail();
    await vi.advanceTimersByTimeAsync(0);
    await coach.say("one");
    expect(raw).toHaveBeenCalledTimes(2);
  });

  it("uses a line that came late, after it was given up on", async () => {
    const { coach, answer, cancelled } = await lateLine();
    answer();
    await vi.advanceTimersByTimeAsync(0);
    await coach.say("one");
    expect(onIssue).toHaveBeenLastCalledWith(null);
    expect(raw).toHaveBeenCalledOnce();
    expect(cancelled()).toBe(false);
  });
});
