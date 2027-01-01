import { describe, expect, it } from "vitest";
import { createPlaylist, withChange } from "../../src/player/playlist";

const plain = { shuffle: false, random: false, repeat: false };
/** The steps of the next count places, the current one first. */
function walk(playlist: ReturnType<typeof createPlaylist>, count: number): number[] {
  const steps = [playlist.current()];
  while (steps.length < count && playlist.next()) steps.push(playlist.current());
  return steps;
}
const sorted = (steps: number[]) => [...steps].sort((a, b) => a - b);

describe("playlist", () => {
  it("goes through the steps once, and stays on the last", () => {
    const playlist = createPlaylist(3, plain);
    expect(walk(playlist, 10)).toEqual([0, 1, 2]);
    expect(playlist.upcoming()).toBeNull();
    expect(playlist.next()).toBe(false);
    expect(playlist.place()).toEqual({ step: 3, length: 3, round: 1 });
  });

  it("starts over with repeat", () => {
    const playlist = createPlaylist(2, { ...plain, repeat: true });
    expect(walk(playlist, 5)).toEqual([0, 1, 0, 1, 0]);
    expect(playlist.place()).toEqual({ step: 1, length: 2, round: 3 });
  });

  it("shuffles every round, each step once", () => {
    const playlist = createPlaylist(6, { ...plain, shuffle: true, repeat: true });
    const steps = walk(playlist, 12);
    expect(sorted(steps.slice(0, 6))).toEqual([0, 1, 2, 3, 4, 5]);
    expect(sorted(steps.slice(6))).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("draws random steps, which can come twice in a row, with no end and no need for repeat", () => {
    const playlist = createPlaylist(3, { ...plain, random: true }, () => 0.5);
    expect(walk(playlist, 10)).toEqual(Array(10).fill(1));
    expect(playlist.upcoming()).toBe(1);
  });

  it("ends again once random is turned off", () => {
    const playlist = createPlaylist(3, { ...plain, random: true });
    walk(playlist, 7);
    playlist.change({ random: false });
    expect(walk(playlist, 10).length).toBeLessThanOrEqual(3);
    expect(playlist.upcoming()).toBeNull();
  });

  it("announces the step that comes, also over the turn of a round", () => {
    const playlist = createPlaylist(4, { ...plain, random: true });
    for (let i = 0; i < 40; i++) {
      const announced = playlist.upcoming();
      playlist.next();
      expect(playlist.current()).toBe(announced);
    }
  });

  it("changes only what is still to come", () => {
    const playlist = createPlaylist(6, plain);
    playlist.next();
    playlist.change({ shuffle: true });
    expect(playlist.current()).toBe(1);
    expect(sorted(walk(playlist, 10))).toEqual([1, 2, 3, 4, 5]);
  });

  it("plays the rest in order when shuffle is turned off", () => {
    const playlist = createPlaylist(6, { ...plain, shuffle: true });
    const first = playlist.current();
    playlist.change({ shuffle: false });
    expect(walk(playlist, 10)).toEqual([first, ...[0, 1, 2, 3, 4, 5].filter((step) => step !== first)]);
  });

  it("keeps shuffle and random apart, the last one turned on", () => {
    expect(withChange({ ...plain, shuffle: true }, { random: true })).toEqual({ ...plain, random: true });
    expect(withChange({ ...plain, random: true }, { shuffle: true })).toEqual({ ...plain, shuffle: true });
  });
});
