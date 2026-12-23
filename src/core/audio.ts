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

  return {
    stop,
    async play(read, onStart) {
      stop();
      const mine = turn;
      try {
        const audio = (context ??= new AudioContext());
        const [bytes] = await Promise.all([read(), audio.resume()]);
        if (mine !== turn) return;
        const buffer = await audio.decodeAudioData(bytes);
        if (mine !== turn) return;
        await new Promise<void>((resolve) => {
          const source = audio.createBufferSource();
          source.buffer = buffer;
          source.connect(audio.destination);
          source.onended = () => resolve();
          silence = () => {
            source.stop();
            resolve();
          };
          source.start();
          onStart();
        });
      } catch (error) {
        if (mine === turn) throw error;
      }
    },
  };
}
