// One session of the coach player: it goes through an artifact's steps, speaks each one,
// keeps the clock and takes commands from buttons and the microphone. It draws nothing:
// fields() is what the player screen shows and telemetry records, view() the rest.
//
// A phase starts with the coach's line. A timed step's clock starts when the line is over,
// so a long line takes nothing from the step.

import type { PlayerView } from "../app/state";
import { config, type PlayerCommand, type PlayerIssue } from "../core/config";
import { text } from "../core/text";
import { keepScreenOn } from "../core/wakeLock";
import type { Artifact, StepMedia } from "../data/shapes";
import { placeOfStep, withMedia, type StepPlace } from "../data/steps";
import type { Flat, ScreenState } from "../telemetry/check";
import type { TrackInput } from "../telemetry/telemetry";
import type { CoachVoice } from "./coachVoice";
import { isRight } from "./answers";
import { commandIn, once, onceInDigits } from "./commands";
import { answerLine, readyLine, stepLine } from "./lines";
import type { Listener, ListenerEvents } from "./listener";
import { createPlaylist, type PlaylistSettings } from "./playlist";

const { listening, timing } = config["content/player.json"];
const HEARD_TEXT_LENGTH = config["telemetry/events.json"].events.find((e) => e.name === "voice_command_unmatched")
  ?.fields.heard_text.max_length;

/** The rest are the microphone's. */
const AUDIO_ISSUES: readonly PlayerIssue[] = ["audio_autoplay_blocked", "speech_audio_failed"];

type Phase = "ready" | "step" | "answer";
export type FinishReason = "completed" | "exited";

/** A step the user spent time on, by its index in the artifact. */
export interface StepSpent {
  index: number;
  /** Playing time from the end of the coach's line, all repeats of the step included. */
  seconds: number;
  /** The answer the user said aloud, as it was heard, and whether it was right. */
  answer?: { said: string; right: boolean };
}

export interface PlayerResult {
  artifact: Artifact;
  /** Playing time: pauses do not count. */
  seconds: number;
  /** Number of steps finished. */
  stepsDone: number;
  /** The steps finished, and the timed ones cut short, in the order done. */
  steps: StepSpent[];
}

export interface PlayerOptions {
  artifact: Artifact;
  createVoice: (onIssue: (issue: PlayerIssue | null) => void) => CoachVoice;
  createListener: (events: ListenerEvents) => Listener;
  onChange(): void;
  track(event: string, input: TrackInput): void;
  /** The last step was done, or the user asked to end. The caller calls stop(). */
  onFinish(reason: FinishReason): void;
}

export interface Player {
  /** Called in the user's click: browsers start sound, and ask for the microphone, only then. */
  start(): void;
  command(command: PlayerCommand): void;
  /** Gives the settings as they are after the change. */
  changePlaylist(change: Partial<PlaylistSettings>): PlaylistSettings;
  /** In a click: tries again what an issue stopped. */
  tryAgain(): void;
  /** Pauses without a word, with the microphone closed, while another screen is over the player. */
  hold(): void;
  /** Back from hold(): still paused, and listening. */
  release(): void;
  /** The current step, to find it in the artifact as it is now. */
  place(): StepPlace;
  /** Shows what AI drew of a step since the session started. */
  showMedia(place: StepPlace, media: StepMedia): void;
  screen(): ScreenState;
  view(): PlayerView;
  /** Ends it, with nothing more said, heard or changed. */
  stop(): PlayerResult;
  /** The coach's last words, after stop(), over the next screen. */
  sayCompleted(): void;
}

const after = (seconds: number, run: () => void) => setTimeout(run, seconds * 1000);

export function createPlayer(options: PlayerOptions): Player {
  const { artifact, onChange } = options;
  const { title, playlist: startSettings } = artifact.document;
  let { steps } = artifact.document;
  const artifactId = String(artifact.id);
  const playlist = createPlaylist(steps.length, startSettings);
  // The service measures all steps of an artifact alike, so the first one tells.
  const timed = steps[0].seconds !== undefined;

  const log: StepSpent[] = [];
  let stepsDone = 0;
  /** Seconds spent on the current step so far. */
  let spent = 0;
  /** The answer said to the current step. Null for none said. */
  let answer: StepSpent["answer"] | null = null;
  let phase: Phase = timed && timing.ready_seconds > 0 ? "ready" : "step";
  let paused = false;
  let held = false;
  let stopped = false;
  let finished: FinishReason | null = null;

  // The clock. It runs from the first phase on; left counts down only while counting.
  let running = false;
  let counting = false;
  let left: number | null = null;
  let played = 0;
  let lastTick = 0;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let letScreenOff = () => {};

  /** Each phase, and each stop of one, has a turn: a line that ends after its turn moves nothing. */
  let turn = 0;
  /** Whether the phase's own line was said, so a resume knows to say it again. */
  let lineSaid = false;

  let saying = 0;
  let speaking = false;
  let asking = false;
  let microphoneOpen = false;
  let listenTimer: ReturnType<typeof setTimeout> | undefined;
  let heardTimer: ReturnType<typeof setTimeout> | undefined;
  let heard: PlayerView["heard"] = null;
  /** The last command heard, whose echo the microphone may still catch. */
  let echo: { command: PlayerCommand; at: number } | null = null;
  let issues: PlayerIssue[] = [];

  const step = () => steps[playlist.current()];
  const shownLeft = () => (left === null ? null : Math.max(0, Math.ceil(left)));
  const microphoneWorks = () => !issues.some((issue) => !AUDIO_ISSUES.includes(issue));

  function screen(): ScreenState {
    const { shuffle, random, repeat } = playlist.settings();
    const place = playlist.place();
    const upcoming = playlist.upcoming();
    const now = step();
    const seconds = phase === "answer" ? null : shownLeft();
    const fields: Record<string, Flat[string] | null | undefined> = {
      artifact_id: artifactId,
      artifact_title: title,
      step_count: steps.length,
      step_index: playlist.current(),
      player_state: paused ? "paused" : "playing",
      shuffle,
      random,
      repeat,
      phase,
      step_text: now.text,
      step_seconds: now.seconds,
      step_reps: now.reps,
      step_media_id: now.media?.id,
      step_media_kind: now.media?.kind,
      step_has_answer: now.answer ? true : null,
      step_answer: phase === "answer" ? now.answer : null,
      answer_right: answer?.right,
      next_step_text: upcoming === null ? null : steps[upcoming].text,
      next_step_seconds: upcoming === null ? null : steps[upcoming].seconds,
      next_step_reps: upcoming === null ? null : steps[upcoming].reps,
      session_seconds: Math.floor(played),
      seconds_left: seconds,
      step_number: place.step,
      round_length: place.length,
      round_number: place.round,
      steps_done: stepsDone,
    };
    const known = Object.entries(fields).filter(([, value]) => value !== null && value !== undefined);
    return { screen: "player", ...(Object.fromEntries(known) as Flat) };
  }

  function track(event: string, stateBefore: ScreenState, stateAfter?: ScreenState, data: Flat = {}): void {
    options.track(event, { stateBefore, stateAfter, data: { artifact_id: artifactId, ...data } });
  }

  // Voice and microphone: one of them at a time.

  /** Each is recorded, so a replay shows a problem for as long as the user saw it. */
  function resolve(over: PlayerIssue[], resolution: "retried" | "recovered"): void {
    issues = issues.filter((issue) => !over.includes(issue));
    for (const issue of over) track("player_issue_resolved", screen(), undefined, { issue, resolution });
  }
  function onIssue(issue: PlayerIssue | null): void {
    if (stopped) return;
    if (issue === null) {
      // A line is heard: whatever was wrong with the sound is over.
      const over = issues.filter((known) => AUDIO_ISSUES.includes(known));
      if (over.length === 0) return;
      resolve(over, "recovered");
    } else if (!issues.includes(issue)) {
      issues = [...issues, issue];
      track("player_issue", screen(), undefined, { issue });
    }
    onChange();
  }
  const voice = options.createVoice(onIssue);
  const listener = options.createListener({
    onHeard,
    onIssue,
    onOpen(open) {
      if (stopped || microphoneOpen === open) return;
      microphoneOpen = open;
      onChange();
    },
  });

  /** Between the counted seconds, and in the moment after an answer, there is no time to say anything. */
  function worthListening(): boolean {
    if (paused) return true;
    return phase !== "answer" && !(countsAloud() && left !== null && left <= timing.count_down_from);
  }
  function listenSoon(): void {
    clearTimeout(listenTimer);
    listenTimer = after(listening.after_speech_seconds, () => {
      if (!stopped && !speaking && !held && worthListening()) listener.start();
    });
  }
  function quiet(): void {
    saying += 1;
    speaking = false;
    clearTimeout(listenTimer);
    listener.stop();
    voice.stop();
  }
  async function say(line: string): Promise<void> {
    const mine = ++saying;
    clearTimeout(listenTimer);
    // Before the first sound: the microphone would hear the coach say a command.
    listener.stop();
    speaking = true;
    onChange();
    await voice.say(line);
    if (mine !== saying || stopped) return;
    speaking = false;
    listenSoon();
    onChange();
  }

  function onHeard(words: string, whole: boolean): void {
    if (stopped || speaking || held) return;
    const { text: question, answer: expected } = step();
    const judge = (heardWords: string) => isRight(heardWords, { text: question, answer: expected! });
    const answerable = whole && expected && phase === "step" && !paused;
    // The repeater says a short word twice. The answer itself may be such a word, as in "bye bye".
    const said = answerable && judge(words) ? words : once(words);
    showHeard(said, null);
    const answered = answerable ? judge(said) || (judge(onceInDigits(said)) ?? judge(said)) : null;
    // Before the commands: the right answer may be one of their words.
    if (answered) return takeAnswer(true, said);
    const command = commandIn(said, paused);
    // Another command is no echo: "pause" and "resume" can come close together.
    const isEcho = echo !== null && performance.now() - echo.at < listening.command_cooldown_seconds * 1000;
    if (isEcho && command === echo?.command) return;
    // An answer said aloud can start with a command's word, so there the whole of it counts.
    if (command && (whole || !step().answer || paused)) {
      showHeard(said, command);
      echo = { command, at: performance.now() };
      take(command, { input: "voice", ...heardFields(said) });
    } else if (answered === false) takeAnswer(false, said);
    else if (whole) track("voice_command_unmatched", screen(), undefined, { ...heardFields(said) });
  }
  /** The newest words: a long sentence must not push them off the line. */
  function shownOf(said: string): string {
    const words = said.split(/\s+/);
    const newest = words.slice(-listening.heard_words).join(" ");
    return (words.length > listening.heard_words ? `… ${newest}` : newest).slice(0, HEARD_TEXT_LENGTH);
  }
  /** What was heard, and what the user saw of it, for a replay. */
  const heardFields = (said: string) => ({
    heard_text: said.slice(0, HEARD_TEXT_LENGTH),
    heard_shown: shownOf(said),
  });
  function showHeard(said: string, command: PlayerCommand | null): void {
    heard = { text: shownOf(said), command };
    clearTimeout(heardTimer);
    heardTimer = after(listening.heard_seconds, () => {
      heard = null;
      onChange();
    });
    onChange();
  }

  // Phases.

  const countsAloud = () =>
    phase === "step" && !step().answer && (step().seconds ?? 0) >= timing.count_down_min_step_seconds;

  function lineOf(which: Phase, index: number, first: boolean): string {
    if (which === "ready") return readyLine(steps[index]);
    // One that was not matched may still be right, as in a language the recognizer does not
    // listen for, so the coach says the answer and does not call it wrong.
    if (which === "answer") return answer?.right ? text("player.say.right") : answerLine(steps[index].answer!);
    return stepLine(steps[index], { first, listening: microphoneWorks() });
  }
  /** The step the session starts with, also when it is repeated. One skipped counts as had. */
  const onFirst = () => playlist.place().round === 1 && playlist.place().step === 1;
  const phaseLine = () => lineOf(phase, playlist.current(), onFirst());

  /** The lines that come next, in the order they are needed. */
  function prepare(): void {
    const lines: string[] = [];
    const upcoming = playlist.upcoming();
    if (phase === "ready") lines.push(lineOf("step", playlist.current(), true));
    if (phase !== "answer" && step().answer) lines.push(answerLine(step().answer!), text("player.say.right"));
    if (upcoming !== null) lines.push(lineOf("step", upcoming, false));
    else lines.push(text("player.say.completed"));
    if (timed) for (let count = timing.count_down_from; count > 0; count--) lines.push(String(count));
    lines.push(text("player.say.paused"), text("player.say.resumed"));
    voice.prepare(lines);
  }

  async function enter(next: Phase): Promise<void> {
    const mine = ++turn;
    phase = next;
    paused = false;
    running = true;
    lineSaid = false;
    left = next === "ready" ? timing.ready_seconds : next === "step" ? (step().seconds ?? null) : null;
    // Getting ready needs no quiet start: its clock runs under the line.
    counting = next === "ready";
    const said = say(phaseLine());
    prepare();
    await said;
    if (mine !== turn || stopped) return;
    lineSaid = true;
    if (next === "answer") left = timing.after_answer_seconds;
    counting = left !== null;
  }

  function keepSpent(): void {
    log.push({ index: playlist.current(), seconds: spent, ...(answer ? { answer } : {}) });
    spent = 0;
  }
  /** A timed step left before its time keeps what was done of it. Of others, only finished ones count. */
  function keepCutShort(): void {
    if (phase === "step" && step().seconds !== undefined && Math.round(spent) > 0) keepSpent();
    spent = 0;
  }
  function moveOn(): void {
    keepCutShort();
    answer = null;
    if (playlist.next()) void enter("step");
    else finished = "completed";
  }
  function finishStep(): void {
    stepsDone += 1;
    keepSpent();
    if (step().answer) void enter("answer");
    else moveOn();
  }
  function takeAnswer(right: boolean, said: string): void {
    const before = screen();
    answer = { said: said.slice(0, HEARD_TEXT_LENGTH), right };
    finishStep();
    track("player_answered", before, screen(), { ...heardFields(said) });
    onChange();
  }
  /** Tells the caller when the last change ended the session. */
  function finishIfOver(): boolean {
    if (finished) options.onFinish(finished);
    return finished !== null;
  }

  function tick(): void {
    const now = performance.now();
    const passed = (now - lastTick) / 1000;
    lastTick = now;
    if (paused || !running) return;
    if (passed > timing.suspended_after_seconds) {
      const before = screen();
      pause();
      listenSoon();
      track("player_auto_paused", before, screen());
      return onChange();
    }
    const newSecond = Math.floor(played + passed) !== Math.floor(played);
    played += passed;
    // The last tick of a step runs past its end.
    if (phase === "step" && lineSaid) spent += left === null ? passed : Math.min(passed, left);
    // The time of the session shows too, also where nothing counts down.
    if (!counting || left === null) return newSecond ? onChange() : undefined;
    const shownBefore = shownLeft()!;
    left -= passed;
    const shown = shownLeft()!;
    if (left <= 0 && (phase !== "ready" || lineSaid)) return timeUp();
    if (shown === shownBefore) return newSecond ? onChange() : undefined;
    if (shown > 0 && shown <= timing.count_down_from && countsAloud()) void say(String(shown));
    else onChange();
  }
  function timeUp(): void {
    const before = screen();
    counting = false;
    if (phase === "ready") void enter("step");
    else if (phase === "step") finishStep();
    else moveOn();
    if (!finishIfOver()) track("player_advanced", before, screen());
  }

  // Commands.

  function pause(): void {
    turn += 1;
    paused = true;
    quiet();
  }
  function take(command: PlayerCommand, how: Flat): void {
    if (stopped || finished) return;
    if ((command === "pause" && paused) || (command === "resume" && !paused)) return;
    const before = screen();
    switch (command) {
      case "pause":
        pause();
        void say(text("player.say.paused"));
        break;
      case "resume":
        // A line that was cut off is said again, with its phase from the start.
        if (!lineSaid) void enter(phase);
        else {
          paused = false;
          void say(text("player.say.resumed"));
        }
        break;
      case "repeat":
        void enter(phase);
        break;
      case "next":
      case "done":
        paused = false;
        if (phase === "ready") void enter("step");
        else if (phase === "step" && (command === "done" || step().seconds === undefined)) finishStep();
        else moveOn();
        break;
      case "exit":
        finished = "exited";
    }
    track("player_command", before, screen(), { command, ...how });
    if (!finishIfOver()) onChange();
  }

  /** Asks for the microphone, for as long as the user may take, or the browser lets it be asked. */
  async function askForMicrophone(): Promise<void> {
    asking = true;
    onChange();
    let limit: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      listener.ask(),
      new Promise<void>((resolve) => (limit = after(listening.permission_wait_seconds, resolve))),
    ]);
    clearTimeout(limit);
    asking = false;
    if (!stopped) onChange();
  }

  return {
    start() {
      voice.unlock();
      letScreenOff = keepScreenOn();
      lastTick = performance.now();
      ticker = setInterval(tick, timing.tick_ms);
      const mine = turn;
      voice.prepare([lineOf(phase, playlist.current(), true)]);
      void askForMicrophone().then(() => {
        // Unless a button started it, or paused it, meanwhile.
        if (mine === turn && !stopped) void enter(phase);
      });
    },
    command(command) {
      voice.unlock();
      take(command, { input: "button" });
    },
    changePlaylist(change) {
      const before = screen();
      playlist.change(change);
      prepare();
      track("player_playlist_changed", before, screen());
      onChange();
      return playlist.settings();
    },
    tryAgain() {
      const microphone = !microphoneWorks();
      resolve(issues, "retried");
      voice.unlock();
      voice.retry();
      // A line cut off here must not start its clock: the phase starts anew, as after a pause.
      if (!paused && !lineSaid) {
        turn += 1;
        counting = false;
      }
      const mine = turn;
      // The line again, so the user hears whether it works now. A clock that runs goes on.
      const lineAgain = () => {
        if (stopped || held) return;
        // Something else was said since, or will be.
        if (paused || mine !== turn) listenSoon();
        else if (!lineSaid) void enter(phase);
        else void say(phaseLine());
      };
      if (microphone) {
        quiet();
        void askForMicrophone().then(lineAgain);
      } else lineAgain();
      onChange();
    },
    hold() {
      held = true;
      if (!paused) pause();
      else quiet();
      onChange();
    },
    release() {
      if (!held) return;
      held = false;
      listenSoon();
    },
    place: () => placeOfStep(steps, playlist.current()),
    showMedia(place, media) {
      steps = withMedia(steps, place, media);
      onChange();
    },
    screen,
    view: () => ({
      microphone: !microphoneWorks()
        ? "off"
        : asking
          ? "asking"
          : microphoneOpen
            ? "listening"
            : speaking || !worthListening()
              ? "speaking"
              : "starting",
      heard,
      issues,
    }),
    stop() {
      keepCutShort();
      stopped = true;
      turn += 1;
      clearInterval(ticker);
      clearTimeout(heardTimer);
      quiet();
      listener.end();
      voice.prepare([]);
      letScreenOff();
      return { artifact, seconds: played, stepsDone, steps: log };
    },
    sayCompleted: () => void voice.say(text("player.say.completed")),
  };
}
