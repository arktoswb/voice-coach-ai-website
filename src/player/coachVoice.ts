// The coach's voice: the service's speech for a line, fetched ahead of its turn and kept,
// so a step does not wait on the network and a repeated line is not asked for again.

import { ApiError, type Api } from "../core/api";
import { AudioBlockedError, type Speaker } from "../core/audio";
import { config, type PlayerIssue } from "../core/config";

const { speech } = config["content/player.json"];

export interface CoachVoice {
  /** Lets sound start. Called in a click: browsers keep a page silent until one. */
  unlock(): void;
  /** Fetches lines that come soon, one after another, the first needed first. */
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

export function createCoachVoice({ api, speaker, voiceId, onIssue }: CoachVoiceOptions): CoachVoice {
  const kept = new Map<string, Promise<ArrayBuffer>>();
  let silent = false;
  let turn = 0;

  function fetchLine(line: string): Promise<ArrayBuffer> {
    const voice = voiceId();
    const key = JSON.stringify([voice, line]);
    let audio = kept.get(key);
    if (!audio) {
      const body = { text: line, ...(voice === null ? {} : { voice_id: voice }) };
      audio = api.raw("/speech", { method: "POST", body }).then((response) => response.arrayBuffer());
      audio.catch((error) => {
        kept.delete(key); // asked for again when its turn comes
        if (error instanceof ApiError && error.code === "speech_unavailable") silent = true;
      });
    }
    // Last used last, so the first is the one to drop.
    kept.delete(key);
    kept.set(key, audio);
    if (kept.size > speech.kept_lines) kept.delete(kept.keys().next().value!);
    return audio;
  }

  return {
    unlock: () => speaker.unlock(),
    prepare(lines) {
      void (async () => {
        for (const line of lines) {
          if (silent) return;
          await fetchLine(line).catch(() => undefined);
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
      const limit = setTimeout(() => {
        if (mine !== turn) return;
        late = true;
        speaker.stop();
      }, speech.max_wait_seconds * 1000);
      try {
        // A copy: decoding takes the bytes it is given.
        const read = async () => (await fetchLine(line)).slice(0);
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
