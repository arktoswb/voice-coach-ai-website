import { describe, expect, it } from "vitest";
import { config } from "../../src/core/config";
import { Repeater } from "../../src/player/repeater";

const { repeater: settings } = config["content/player.json"];
const RATE = 16_000;
const BLOCK = 128;

/** What comes out for parts of sound, each a level and its seconds. */
function pass(repeater: Repeater, parts: [level: number, seconds: number][]): number[] {
  const sound = parts.flatMap(([level, seconds]) =>
    Array.from({ length: Math.round((seconds * RATE) / BLOCK) * BLOCK }, (_, i) => (i % 2 ? level : -level)),
  );
  const result: number[] = [];
  for (let at = 0; at < sound.length; at += BLOCK) {
    const output = new Float32Array(BLOCK);
    repeater.process(Float32Array.from(sound.slice(at, at + BLOCK)), output);
    result.push(...output);
  }
  return result;
}
const LOUD = Math.min(1, settings.min_level * settings.over_noise * 5);
const loudSeconds = (sound: number[]) => sound.filter((x) => Math.abs(x) > LOUD / 2).length / RATE;
const word = (settings.min_seconds + settings.max_seconds) / 2;
const pause = settings.silence_seconds + settings.max_seconds + 1;

describe("repeater", () => {
  it("says a short word twice", () => {
    const heard = pass(new Repeater(RATE, settings), [
      [0, 1],
      [LOUD, word],
      [0, pause],
    ]);
    expect(loudSeconds(heard)).toBeCloseTo(2 * word, 1);
  });

  it("leaves longer speech and clicks as they are", () => {
    for (const seconds of [settings.max_seconds + 0.2, settings.min_seconds / 2]) {
      const heard = pass(new Repeater(RATE, settings), [
        [0, 1],
        [LOUD, seconds],
        [0, pause],
      ]);
      expect(loudSeconds(heard)).toBeCloseTo(seconds, 1);
    }
  });

  it("stops repeating when the user speaks on", () => {
    const long = settings.max_seconds + 0.5;
    const quiet = settings.silence_seconds + 0.05;
    const heard = pass(new Repeater(RATE, settings), [
      [0, 1],
      [LOUD, word],
      [0, quiet],
      [LOUD, long],
      [0, pause],
    ]);
    expect(loudSeconds(heard)).toBeLessThan(word + long + 0.1);
  });

  it("forgets a word when reset", () => {
    const repeater = new Repeater(RATE, settings);
    pass(repeater, [
      [0, 1],
      [LOUD, word],
    ]);
    repeater.reset();
    expect(loudSeconds(pass(repeater, [[0, pause]]))).toBe(0);
  });
});
