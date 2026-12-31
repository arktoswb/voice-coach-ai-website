import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config, type PlayerIssue } from "../../src/core/config";
import { text } from "../../src/core/text";
import type { ArtifactStep } from "../../src/data/shapes";
import { wordFor } from "../../src/player/commands";
import type { ListenerEvents } from "../../src/player/listener";
import { createPlayer, type Player } from "../../src/player/player";
import { checkEvent } from "../../src/telemetry/check";
import type { TrackInput } from "../../src/telemetry/telemetry";
import { artifact } from "../app/service";

const { answers, listening, timing } = config["content/player.json"];
const LINE_SECONDS = 1;
// Longer than the seconds counted out loud, and than any wait in the config a test skips.
const SECONDS = Math.ceil(timing.count_down_min_step_seconds) + timing.count_down_from + 20;

let ears: ListenerEvents;
let issueOfVoice: (issue: PlayerIssue | null) => void;
let open = false;
let asked: () => void;
const listener = {
  ask: vi.fn(() => new Promise<void>((resolve) => (asked = resolve))),
  end: vi.fn(),
  start: vi.fn(() => {
    open = true;
    ears.onOpen(true);
  }),
  stop: vi.fn(() => {
    open = false;
    ears.onOpen(false);
  }),
};
let endLine = () => {};
const voice = {
  unlock: vi.fn(),
  prepare: vi.fn<(lines: string[]) => void>(),
  retry: vi.fn(),
  stop: vi.fn(() => endLine()),
  say: vi.fn<(line: string) => Promise<void>>(() => {
    expect(open, "the microphone is open while the coach speaks").toBe(false);
    endLine();
    return new Promise<void>((resolve) => {
      endLine = resolve;
      setTimeout(resolve, LINE_SECONDS * 1000);
    });
  }),
};
const track = vi.fn<(event: string, input: TrackInput) => void>();
const onFinish = vi.fn();
const onChange = vi.fn();
let player: Player;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  open = false;
});
afterEach(() => {
  player.stop();
  // What it recorded matches the catalog.
  for (const [event, { stateBefore, stateAfter, data }] of track.mock.calls)
    expect(
      checkEvent(
        {
          event_id: "x",
          event,
          client_system: {},
          time_user: "",
          session_id: "s",
          user_id: "1",
          state_before: stateBefore,
          ...(stateAfter ? { state_after: stateAfter } : {}),
          event_data: data,
        },
        config["telemetry/events.json"],
        config["telemetry/format.json"],
      ),
    ).toEqual([]);
  vi.useRealTimers();
});

const wait = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);
const said = () => voice.say.mock.calls.map(([line]) => line);
const events = () => track.mock.calls.map(([event]) => event);
/** Until the coach is silent and listens. */
const toListening = () => wait(LINE_SECONDS + listening.after_speech_seconds + 0.01);
const hear = async (words: string, whole = true) => {
  ears.onHeard(words, whole);
  await wait(0);
};

async function play(steps: ArtifactStep[], playlist = {}): Promise<void> {
  const base = artifact(7, "Test");
  player = createPlayer({
    artifact: {
      ...base,
      document: { ...base.document, steps, playlist: { shuffle: false, random: false, repeat: false, ...playlist } },
    },
    createVoice: (onIssue) => {
      issueOfVoice = onIssue;
      return voice;
    },
    createListener: (given) => {
      ears = given;
      return listener;
    },
    onChange,
    track,
    onFinish,
  });
  player.start();
  asked();
  await wait(0);
}

it("fetches no more lines once it is stopped", async () => {
  await play([{ text: "One" }, { text: "Two" }]);
  expect(voice.prepare.mock.lastCall![0]).not.toEqual([]);
  player.stop();
  expect(voice.prepare).toHaveBeenLastCalledWith([]);
});

const counted: ArtifactStep[] = [
  { text: "Squats", reps: 20 },
  { text: "Lunges", reps: 10 },
];
const timedSteps: ArtifactStep[] = [
  { text: "Tree", seconds: SECONDS },
  { text: "Dog", seconds: SECONDS },
];
const quiz: ArtifactStep[] = [{ text: "Two and two?", answer: "Four" }, { text: "Three and three?" }];
/** Past the countdown before a timed session, and the first step's line. */
const toFirstStep = async () => {
  await wait(Math.max(timing.ready_seconds, LINE_SECONDS) + 0.5);
  await wait(LINE_SECONDS);
};

describe("counted steps", () => {
  it("wait for the user, by voice or button, and end the session after the last", async () => {
    await play(counted);
    expect(said()[0]).toContain("Squats");
    await wait(600);
    expect(player.screen()).toMatchObject({ step_index: 0, step_reps: 20 });
    await hear(wordFor("done"));
    expect(player.screen()).toMatchObject({ step_index: 1, steps_done: 1 });
    expect(track).toHaveBeenLastCalledWith(
      "player_command",
      expect.objectContaining({ data: expect.objectContaining({ command: "done", input: "voice" }) }),
    );
    await toListening();
    player.command("next");
    expect(onFinish).toHaveBeenCalledExactlyOnceWith("completed");
    expect(player.stop()).toMatchObject({ stepsDone: 2, steps: [{ index: 0 }, { index: 1 }] });
  });

  it("start with a go on the first timed step only, also when it is skipped", async () => {
    await play([...timedSteps, ...timedSteps], { repeat: true });
    await toFirstStep();
    player.command("next");
    await wait(LINE_SECONDS + SECONDS + LINE_SECONDS);
    player.command("next");
    player.command("next");
    const go = said().filter((line) => line.includes(text("player.say.go")));
    expect(go).toHaveLength(1);
    expect(go[0]).toContain(timedSteps[0].text);
  });

  it("say what to say on the first step only", async () => {
    await play(counted);
    await toListening();
    player.command("done");
    expect(said().map((line) => line.includes(text("player.say.done_reminder", { word: wordFor("done") })))).toEqual([
      true,
      false,
    ]);
  });
});

describe("timed steps", () => {
  it("count from the end of the coach's line, out loud at the end, and go on by themselves", async () => {
    await play(timedSteps);
    if (timing.ready_seconds > 0) expect(player.screen().phase).toBe("ready");
    await toFirstStep();
    expect(player.screen()).toMatchObject({ phase: "step", step_index: 0 });
    await wait(SECONDS);
    const numbers = Array.from({ length: timing.count_down_from }, (_, i) => String(timing.count_down_from - i));
    expect(said().filter((line) => /^\d+$/.test(line))).toEqual(numbers);
    await wait(1);
    expect(player.screen()).toMatchObject({ step_index: 1, steps_done: 1 });
    expect(events()).toContain("player_advanced");
    await wait(LINE_SECONDS + SECONDS + 1);
    expect(onFinish).toHaveBeenCalledExactlyOnceWith("completed");
  });

  it("keep the time spent on them, whole or cut short, without pauses and the coach's line", async () => {
    await play([...timedSteps, ...timedSteps]);
    await toFirstStep();
    await wait(SECONDS + 1);
    expect(player.screen()).toMatchObject({ step_index: 1, steps_done: 1 });
    await wait(LINE_SECONDS + 5);
    player.command("pause");
    await wait(300);
    player.command("resume");
    player.command("next");
    // Left while the coach still says it: no time was spent on it.
    player.command("next");
    expect(player.screen()).toMatchObject({ step_index: 3, steps_done: 1 });
    await wait(LINE_SECONDS + 7);
    const { steps, stepsDone } = player.stop();
    expect(stepsDone).toBe(1);
    expect(steps.map(({ index }) => index)).toEqual([0, 1, 3]);
    expect(steps[0].seconds).toBeCloseTo(SECONDS, 5);
    expect(steps[1].seconds).toBeGreaterThan(4);
    expect(steps[1].seconds).toBeLessThan(7);
    expect(Math.round(steps[2].seconds)).toBe(7);
  });

  it("stand still while paused, which counts as no playing time", async () => {
    await play(timedSteps);
    await toFirstStep();
    await wait(5);
    player.command("pause");
    const left = player.screen().seconds_left;
    await wait(300);
    expect(player.screen()).toMatchObject({ player_state: "paused", seconds_left: left });
    await hear(wordFor("resume"));
    expect(player.screen()).toMatchObject({ player_state: "playing", seconds_left: left });
    await wait(2);
    expect(player.screen().seconds_left).toBeLessThan(Number(left));
    expect(player.stop().seconds).toBeLessThan(60);
  });

  it("count the session's time, also where nothing counts down", async () => {
    await play(counted);
    onChange.mockClear();
    await wait(LINE_SECONDS + 10);
    expect(Number(player.screen().session_seconds)).toBeGreaterThanOrEqual(10);
    expect(onChange.mock.calls.length).toBeGreaterThanOrEqual(10);
    player.command("pause");
    const { session_seconds } = player.screen();
    await wait(30);
    expect(player.screen()).toMatchObject({ session_seconds });
  });

  it("say a line again that a pause cut off", async () => {
    await play(timedSteps);
    player.command("pause");
    player.command("resume");
    expect(said().filter((line) => line === said()[0])).toHaveLength(2);
  });

  it("start over with repeat", async () => {
    await play(timedSteps);
    await toFirstStep();
    await wait(10);
    player.command("repeat");
    expect(player.screen()).toMatchObject({ step_index: 0, seconds_left: SECONDS });
  });

  it("pause when the clock stood still, as on a locked phone", async () => {
    await play(timedSteps);
    await toFirstStep();
    const now = performance.now();
    vi.spyOn(performance, "now").mockImplementation(() => now + (timing.suspended_after_seconds + 5) * 1000);
    await wait(timing.tick_ms / 1000);
    vi.mocked(performance.now).mockRestore();
    expect(player.screen()).toMatchObject({ player_state: "paused", step_index: 0, steps_done: 0 });
    // Recorded, so a replay shows the pause too.
    await wait(1);
    const pauses = track.mock.calls.filter(([event]) => event === "player_auto_paused");
    expect(pauses).toHaveLength(1);
    expect(pauses[0][1]).toMatchObject({
      stateBefore: { player_state: "playing", step_index: 0 },
      stateAfter: { player_state: "paused", step_index: 0 },
    });
  });
});

describe("answers", () => {
  it("are said after the step, before the next one", async () => {
    await play(quiz);
    await toListening();
    expect(player.screen().step_answer).toBeUndefined();
    await hear(wordFor("next"));
    expect(player.screen()).toMatchObject({ phase: "answer", step_answer: "Four", steps_done: 1 });
    expect(said().at(-1)).toBe("Four.");
    await wait(LINE_SECONDS + timing.after_answer_seconds + 0.5);
    expect(player.screen()).toMatchObject({ phase: "step", step_index: 1 });
  });

  it("said aloud by the user do not count as a command by their first word", async () => {
    await play(quiz);
    await toListening();
    await hear(wordFor("next"), false);
    expect(player.screen().phase).toBe("step");
    const talk = Array.from({ length: answers.max_extra_words + listening.max_command_words + 2 }, () => "word");
    await hear(`${wordFor("next")} ${talk.join(" ")}`);
    expect(player.screen().phase).toBe("step");
    expect(events()).toContain("voice_command_unmatched");
  });
});

describe("answers said aloud", () => {
  it("go on when they are right", async () => {
    await play([...quiz, ...quiz]);
    await toListening();
    await hear("four", false);
    expect(player.screen()).toMatchObject({ phase: "step", step_has_answer: true });
    await hear("four");
    expect(said().at(-1)).toBe(text("player.say.right"));
    expect(player.screen()).toMatchObject({
      phase: "answer",
      step_answer: "Four",
      answer_right: true,
    });
    expect(track).toHaveBeenLastCalledWith(
      "player_answered",
      expect.objectContaining({ data: expect.objectContaining({ heard_text: "four" }) }),
    );
    await wait(LINE_SECONDS + timing.after_answer_seconds + 0.5);
    expect(player.screen()).toMatchObject({ step_index: 1, steps_done: 1 });
    expect(player.screen().answer_right).toBeUndefined();
    expect(player.stop().steps).toEqual([
      { index: 0, seconds: expect.any(Number), answer: { said: "four", right: true } },
    ]);
  });

  it("are right when a short one is heard twice, as the repeater says it", async () => {
    for (const [answer, words, said] of [
      ["Six", "Six six", "Six"],
      ["Nine", "99", "99"],
      ["Bye bye", "Bye bye", "Bye bye"],
    ]) {
      await play([{ text: "Well?", answer }, { text: "Two" }]);
      await toListening();
      await hear(words);
      expect(player.screen().answer_right, words).toBe(true);
      expect(player.stop().steps[0].answer!.said).toBe(said);
    }
  });

  it("are followed by the right one when they do not match, and not called wrong", async () => {
    await play(quiz);
    await toListening();
    await hear("five");
    expect(said().at(-1)).toBe("Four.");
    expect(player.screen()).toMatchObject({ phase: "answer", answer_right: false, steps_done: 1 });
    expect(player.stop().steps[0].answer).toEqual({ said: "five", right: false });
  });

  it("may be a command's word", async () => {
    await play([{ text: "The opposite of go?", answer: wordFor("pause") }, { text: "Two" }]);
    await toListening();
    await hear(wordFor("pause"));
    expect(player.screen()).toMatchObject({ player_state: "playing", answer_right: true });
  });

  it("end a timed question early, and do not count while paused", async () => {
    await play([{ text: "Two and two?", answer: "Four", seconds: SECONDS }]);
    await toFirstStep();
    await wait(listening.after_speech_seconds + 0.01);
    player.command("pause");
    await toListening();
    await hear("four");
    expect(player.screen()).toMatchObject({ phase: "step", player_state: "paused" });
    player.command("resume");
    await toListening();
    await hear("four");
    expect(player.screen()).toMatchObject({ phase: "answer", answer_right: true });
  });
});

describe("listening", () => {
  it("starts shortly after the coach stops, and never while the coach speaks", async () => {
    await play(counted);
    expect(player.view().microphone).toBe("speaking");
    await wait(LINE_SECONDS);
    expect(open).toBe(false);
    await wait(listening.after_speech_seconds + 0.01);
    expect(open).toBe(true);
    // What the recognizer still tells of the coach's voice is not the user's.
    player.command("repeat");
    await hear(wordFor("done"));
    expect(player.screen().steps_done).toBe(0);
    expect(player.view().heard).toBeNull();
  });

  it("ignores the echo of a command just taken, but shows it", async () => {
    await play([...counted, ...counted]);
    await toListening();
    // Said and over at once, as with no sound.
    voice.say.mockResolvedValueOnce(undefined);
    await hear(wordFor("done"));
    await wait(listening.after_speech_seconds + 0.01);
    await hear(wordFor("done"));
    expect(player.screen().step_index).toBe(1);
    expect(player.view().heard?.text).toBe(wordFor("done"));
    await wait(listening.command_cooldown_seconds);
    await hear(wordFor("done"));
    expect(player.screen().step_index).toBe(2);
  });

  it("takes another command right after one, which is no echo", async () => {
    await play(counted);
    await toListening();
    voice.say.mockResolvedValueOnce(undefined);
    await hear(wordFor("pause"));
    await wait(listening.after_speech_seconds + 0.01);
    await hear(wordFor("resume"));
    expect(player.screen().player_state).toBe("playing");
  });

  it("records what was heard and what was shown of it", async () => {
    await play(timedSteps);
    await toFirstStep();
    const words = Array.from({ length: 300 }, (_, i) => `w${i}`);
    await hear(words.join(" "));
    const shown = `… ${words.slice(-listening.heard_words).join(" ")}`;
    expect(player.view().heard?.text).toBe(shown);
    const { data } = track.mock.calls.findLast(([event]) => event === "voice_command_unmatched")![1];
    expect(data).toMatchObject({ heard_shown: shown });
    expect(words.join(" ").startsWith(String(data!.heard_text))).toBe(true);
  });

  it("shows what was heard for a while, a command apart from talk", async () => {
    await play(counted);
    await toListening();
    await hear("hello there");
    expect(player.view().heard).toEqual({ text: "hello there", command: null });
    await wait(listening.heard_seconds);
    expect(player.view().heard).toBeNull();
    await hear(wordFor("pause"));
    expect(player.view().heard).toEqual({ text: wordFor("pause"), command: "pause" });
  });

  it("leaves the buttons working without a microphone, and tries again when asked", async () => {
    await play(counted);
    ears.onIssue("microphone_denied");
    expect(player.view()).toMatchObject({ microphone: "off", issues: ["microphone_denied"] });
    expect(events()).toContain("player_issue");
    player.command("done");
    expect(player.screen().step_index).toBe(1);
    player.tryAgain();
    expect(listener.ask).toHaveBeenCalledTimes(2);
    expect(player.view().issues).toEqual([]);
  });

  it("records when a problem is over: tried again, or a line heard", async () => {
    await play(counted);
    const resolved = () =>
      track.mock.calls.filter(([event]) => event === "player_issue_resolved").map(([, { data }]) => data);
    ears.onIssue("microphone_denied");
    issueOfVoice("speech_audio_failed");
    issueOfVoice(null);
    const { artifact_id } = player.screen();
    const heard = { artifact_id, issue: "speech_audio_failed", resolution: "recovered" };
    expect(resolved()).toEqual([heard]);
    expect(player.view().issues).toEqual(["microphone_denied"]);
    issueOfVoice(null);
    player.tryAgain();
    expect(resolved()).toEqual([heard, { artifact_id, issue: "microphone_denied", resolution: "retried" }]);
  });

  /** A timed session in its first step, whose line the coach is still saying. */
  const inFirstLine = async () => {
    await play(timedSteps);
    await wait(Math.max(timing.ready_seconds, LINE_SECONDS) + LINE_SECONDS / 2);
    expect(player.screen()).toMatchObject({ phase: "step", seconds_left: SECONDS });
  };

  it.each(["microphone_denied", "speech_audio_failed"] as const)(
    "starts the clock after the line said again, when %s is tried again during the line",
    async (issue) => {
      await inFirstLine();
      ears.onIssue(issue);
      const before = said().length;
      player.tryAgain();
      if (issue === "microphone_denied") {
        await wait(listening.permission_wait_seconds / 2);
        expect(said()).toHaveLength(before);
        expect(player.screen().seconds_left).toBe(SECONDS);
        asked();
      }
      await wait(LINE_SECONDS / 2);
      expect(said().slice(before)).toEqual([said()[before - 1]]);
      expect(player.screen().seconds_left).toBe(SECONDS);
      await wait(LINE_SECONDS / 2 + 2.5);
      expect(player.screen().seconds_left).toBeLessThan(SECONDS);
      expect(player.stop().steps[0].seconds).toBeLessThan(3);
    },
  );

  it("lets a clock that runs go on while the microphone is tried again", async () => {
    await inFirstLine();
    await wait(LINE_SECONDS + 3);
    const left = Number(player.screen().seconds_left);
    ears.onIssue("microphone_denied");
    player.tryAgain();
    await wait(2);
    asked();
    await wait(LINE_SECONDS / 2);
    expect(player.screen().seconds_left).toBeLessThan(left - 1);
  });

  it("says no line twice when a command comes while the browser asks for the microphone again", async () => {
    await inFirstLine();
    ears.onIssue("microphone_denied");
    player.tryAgain();
    player.command("next");
    const lines = said();
    asked();
    await toListening();
    expect(said()).toEqual(lines);
    expect(player.screen().step_index).toBe(1);
    expect(open).toBe(true);
  });

  it("does not wait for a user who does not answer the browser", async () => {
    const steps = counted;
    await play(steps);
    player.stop();
    vi.clearAllMocks();
    const base = artifact(7, "Test");
    player = createPlayer({
      artifact: { ...base, document: { ...base.document, steps } },
      createVoice: () => voice,
      createListener: () => listener,
      onChange: vi.fn(),
      track,
      onFinish,
    });
    player.start();
    expect(player.view().microphone).toBe("asking");
    expect(voice.say).not.toHaveBeenCalled();
    await wait(listening.permission_wait_seconds);
    expect(voice.say).toHaveBeenCalledOnce();
  });

  it("is closed while another screen is over the player", async () => {
    await play(counted);
    await toListening();
    player.hold();
    await wait(60);
    expect(open).toBe(false);
    player.release();
    await wait(listening.after_speech_seconds + 0.01);
    expect(open).toBe(true);
    expect(player.screen().player_state).toBe("paused");
  });
});
