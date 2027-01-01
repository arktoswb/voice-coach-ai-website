// The order the player goes through an artifact's steps in. Steps are indexes into the
// artifact's list, as the Session Log takes them.

export interface PlaylistSettings {
  /** Every step once a round, in a mixed order. */
  shuffle: boolean;
  /** Each step drawn by chance, so one can come twice, with no end. Never on together with shuffle. */
  random: boolean;
  /** Another round after the last step. Changes nothing while random is on. */
  repeat: boolean;
}

export interface Playlist {
  settings(): PlaylistSettings;
  /** Changes the order of what is still to come. What was played stays, and so does the current step. */
  change(change: Partial<PlaylistSettings>): void;
  current(): number;
  /** The step after this one, or null on the last. Never null without an end. */
  upcoming(): number | null;
  /** Goes to the next step. False on the last, where it stays. */
  next(): boolean;
  /** The current step's place in its round, and the round's number, from 1. */
  place(): { step: number; length: number; round: number };
}

/** Exactly one of shuffle and random, or neither: the one just turned on wins. */
export function withChange(settings: PlaylistSettings, change: Partial<PlaylistSettings>): PlaylistSettings {
  const next = { ...settings, ...change };
  if (next.shuffle && next.random) return change.shuffle ? { ...next, random: false } : { ...next, shuffle: false };
  return next;
}

/** Whether the steps go on until the user finishes. */
export const isEndless = ({ random, repeat }: { random: boolean; repeat: boolean }): boolean => random || repeat;

export function createPlaylist(count: number, start: PlaylistSettings, chance: () => number = Math.random): Playlist {
  let settings = withChange(start, {});
  let position = 0;
  let round = 1;
  let order = rest([]);
  // Drawn when it is first asked for, so what is announced as next is what comes.
  let following: number[] | null = null;

  /** The steps of a round after those already played in it. */
  function rest(played: number[]): number[] {
    const left = Array.from({ length: count }, (_, step) => step).filter((step) => !played.includes(step));
    if (settings.random)
      return Array.from({ length: Math.max(0, count - played.length) }, () => Math.floor(chance() * count));
    if (settings.shuffle)
      for (let i = left.length - 1; i > 0; i--) {
        const j = Math.floor(chance() * (i + 1));
        [left[i], left[j]] = [left[j], left[i]];
      }
    return left;
  }
  const nextRound = () => (following ??= rest([]));

  return {
    settings: () => settings,
    change(change) {
      const next = withChange(settings, change);
      const reordered = next.shuffle !== settings.shuffle || next.random !== settings.random;
      settings = next;
      if (!reordered) return;
      const played = order.slice(0, position + 1);
      order = [...played, ...rest(played)];
      following = null;
    },
    current: () => order[position],
    upcoming() {
      if (position + 1 < order.length) return order[position + 1];
      return isEndless(settings) ? nextRound()[0] : null;
    },
    next() {
      if (position + 1 < order.length) {
        position += 1;
        return true;
      }
      if (!isEndless(settings)) return false;
      order = nextRound();
      following = null;
      position = 0;
      round += 1;
      return true;
    },
    place: () => ({ step: position + 1, length: order.length, round }),
  };
}
