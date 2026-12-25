// Plays one sound at a time from bytes, such as the service's speech. It uses Web Audio:
// started by the click itself, it may play once the bytes arrive, where a media element
// asked to play that late is refused by Safari.

export interface Speaker {
  /**
   * Stops what plays, reads the sound and plays it. Resolves when it ends or is stopped;
   * rejects when it cannot be read or decoded. onStart runs when it is first heard.
   */
  play(read: () => Promise<ArrayBuffer>, onStart: () => void): Promise<void>;
  stop(): void;
}

export function createSpeaker(): Speaker {
  let context: AudioContext | null = null;
  // Each play has a turn; one whose turn is over neither starts nor reports.
  let turn = 0;
  let silence = () => {};

  function stop(): void {
    turn += 1;
    silence();
    silence = () => {};
  }

  /** Reads and plays the sound of one turn. ended runs when it was heard to its end. */
  async function run(
    mine: number,
    read: () => Promise<ArrayBuffer>,
    onStart: () => void,
    ended: () => void,
  ): Promise<void> {
    const audio = (context ??= new AudioContext());
    const [bytes] = await Promise.all([read(), audio.resume()]);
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
