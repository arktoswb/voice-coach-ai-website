// Plays one sound at a time from bytes, such as the service's speech. It uses Web Audio:
// started by the click itself, it may play once the bytes arrive, where a media element
// asked to play that late is refused by Safari.

import { config } from "./config";

/** The browser does not let the page make sound until the user clicks on it. */
export class AudioBlockedError extends Error {
  constructor() {
    super("The browser blocked the sound.");
    this.name = "AudioBlockedError";
  }
}

export interface Speaker {
  /** Lets later sounds start by themselves. Called in a click. */
  unlock(): void;
  /**
   * Stops what plays, reads the sound and plays it. Resolves when it ends or is stopped;
   * rejects when it cannot be read or decoded, and with AudioBlockedError when the browser
   * does not start it. onStart runs when it is first heard.
   */
  play(read: () => Promise<ArrayBuffer>, onStart: () => void): Promise<void>;
  stop(): void;
}

export function createSpeaker(): Speaker {
  let context: AudioContext | null = null;
  const contextNow = () => (context ??= new AudioContext());
  // Each play has a turn; one whose turn is over neither starts nor reports.
  let turn = 0;
  let silence = () => {};

  function stop(): void {
    turn += 1;
    silence();
    silence = () => {};
  }

  /** Resolves when the browser lets sound start. One that does not answers nothing, so the wait has an end. */
  async function started(audio: AudioContext): Promise<void> {
    const seconds = config["content/player.json"].speech.audio_start_seconds;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const blocked = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new AudioBlockedError()), seconds * 1000);
    });
    try {
      await Promise.race([audio.resume(), blocked]);
    } catch {
      throw new AudioBlockedError();
    } finally {
      clearTimeout(timer);
    }
  }

  /** Reads and plays the sound of one turn. ended runs when it was heard to its end. */
  async function run(
    mine: number,
    read: () => Promise<ArrayBuffer>,
    onStart: () => void,
    ended: () => void,
  ): Promise<void> {
    const audio = contextNow();
    const [bytes] = await Promise.all([read(), started(audio)]);
    if (mine !== turn) return;
    const buffer = await audio.decodeAudioData(bytes);
    if (mine !== turn) return;
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(audio.destination);
    source.onended = ended;
    silence = () => {
      source.stop();
      ended();
    };
    source.start();
    onStart();
  }

  return {
    unlock() {
      // A refusal, or a browser with no sound, shows when something plays.
      try {
        contextNow()
          .resume()
          .catch(() => undefined);
      } catch {
        return;
      }
    },
    stop,
    play(read, onStart) {
      stop();
      const mine = turn;
      return new Promise((resolve, reject) => {
        // Until it is heard, stopping only ends the wait: what is still read or decoded is dropped.
        silence = resolve;
        run(mine, read, onStart, resolve).catch((error) => {
          if (mine === turn) reject(error);
        });
      });
    },
  };
}
