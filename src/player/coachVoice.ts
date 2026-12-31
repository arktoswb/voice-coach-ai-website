// The coach's voice: the service's speech for a line, fetched ahead of its turn and kept,
// so a step does not wait on the network and a repeated line is not asked for again.

import { ApiError, type Api } from "../core/api";
import { AudioBlockedError, type Speaker } from "../core/audio";
import { config, type PlayerIssue } from "../core/config";

const { speech } = config["content/player.json"];

export interface CoachVoice {
  /** Lets sound start. Called in a click: browsers keep a page silent until one. */
  unlock(): void;
  /**
   * Fetches lines that come soon, one after another, the first needed first, in place of
   * those of the last call not asked for yet. An empty list ends it.
   */
  prepare(lines: string[]): void;
  /** Speaks a line in place of what is spoken. Resolves when it was said, stopped or could not be. */
  say(line: string): Promise<void>;
  stop(): void;
  /** Tries again after the service said it has no voice. */
  retry(): void;
}

export interface CoachVoiceOptions {
  api: Api;
  speaker: Speaker;
  /** The voice in the user's settings now. */
  voiceId: () => string | null;
  /** The voice does not work, or null when a line is heard. */
  onIssue(issue: PlayerIssue | null): void;
}

/** The audio of a line, here or on its way. */
interface Line {
  audio: Promise<ArrayBuffer>;
  here: boolean;
  /** Given up on while on its way. It is used if it still comes, else the next turn of the line asks anew. */
  late: boolean;
  cancel(): void;
}

export function createCoachVoice({ api, speaker, voiceId, onIssue }: CoachVoiceOptions): CoachVoice {
  const kept = new Map<string, Line>();
  let silent = false;
  let turn = 0;
  /** Apart from turn: a line said, or a pause, does not end the fetching of what comes next. */
  let preparing = 0;

  function fetchLine(line: string): Line {
    const voice = voiceId();
    const key = JSON.stringify([voice, line]);
    let known = kept.get(key);
    if (known?.late) {
      known.cancel();
      known = undefined;
    }
    const wanted = known ?? askFor(line, voice, key);
    // Last used last, so the first is the one to drop.
    kept.delete(key);
    kept.set(key, wanted);
    if (kept.size > speech.kept_lines) kept.delete(kept.keys().next().value!);
    return wanted;
  }
  function askFor(line: string, voice: string | null, key: string): Line {
    const request = new AbortController();
    const body = { text: line, ...(voice === null ? {} : { voice_id: voice }) };
    const audio = api
      .raw("/speech", { method: "POST", body, signal: request.signal })
      .then((response) => response.arrayBuffer());
    const asked: Line = { audio, here: false, late: false, cancel: () => request.abort() };
    audio.then(
      () => {
        asked.here = true;
        asked.late = false;
      },
      (error) => {
        // Asked for again when its turn comes, unless it was already.
        if (kept.get(key) === asked) kept.delete(key);
        if (error instanceof ApiError && error.code === "speech_unavailable") silent = true;
      },
    );
    return asked;
  }

  return {
    unlock: () => speaker.unlock(),
    prepare(lines) {
      const mine = ++preparing;
      void (async () => {
        for (const line of lines) {
          if (silent || mine !== preparing) return;
          await fetchLine(line).audio.catch(() => undefined);
        }
      })();
    },
    async say(line) {
      const mine = ++turn;
      if (silent) {
        speaker.stop();
        onIssue("speech_audio_failed");
        return;
      }
      let late = false;
      let wanted: Line | undefined;
      const limit = setTimeout(() => {
        if (mine !== turn) return;
        late = true;
        if (wanted && !wanted.here) wanted.late = true;
        speaker.stop();
      }, speech.max_wait_seconds * 1000);
      try {
        // A copy: decoding takes the bytes it is given.
        const read = async () => {
          wanted = fetchLine(line);
          return (await wanted.audio).slice(0);
        };
        await speaker.play(read, () => {
          clearTimeout(limit);
          onIssue(null);
        });
        if (late) onIssue("speech_audio_failed");
      } catch (error) {
        if (mine === turn)
          onIssue(error instanceof AudioBlockedError ? "audio_autoplay_blocked" : "speech_audio_failed");
      } finally {
        clearTimeout(limit);
      }
    },
    stop() {
      turn += 1;
      speaker.stop();
    },
    retry() {
      silent = false;
    },
  };
}
