import { describe, expect, it } from "vitest";
import { duration } from "../../src/core/format";
import { text } from "../../src/core/text";
import { sessionText } from "../../src/player/sessionText";
import { artifact } from "../app/service";

const document = {
  ...artifact(7, "Mix").document,
  steps: [{ text: "Plank", seconds: 45 }, { text: "Squats", reps: 20 }, { text: "Left hand, red" }],
};
const LONG = 10_000;
const step = (name: string, detail: string) => text("player.log.step", { step: name, detail });

describe("the coach's Session Log entry", () => {
  it("names the artifact and the time, and each step with the time spent on it", () => {
    const steps = [
      { index: 0, seconds: 45 },
      { index: 0, seconds: 39.8 },
      { index: 1, seconds: 31 },
      { index: 2, seconds: 0.2 },
    ];
    expect(sessionText(document, { seconds: 130, steps }, LONG).split("\n")).toEqual([
      text("player.log.title", { title: "Mix", duration: duration(130) }),
      step("Plank", duration(45)),
      step("Plank", text("player.log.part", { spent: duration(40), planned: duration(45) })),
      expect.stringContaining(duration(31)),
      "Left hand, red",
    ]);
  });

  it("has the answer heard and the right one, and counts nothing", () => {
    const steps = ["One?", "Two?", "Three?"].map((name) => ({ text: name, answer: `${name.slice(0, -1)}.` }));
    const spent = [
      { index: 0, seconds: 6, answer: { said: "1", right: true } },
      { index: 1, seconds: 0, answer: { said: "7.", right: false } },
      { index: 2, seconds: 0 },
    ];
    expect(sessionText({ ...document, steps }, { seconds: 9, steps: spent }, LONG).split("\n")).toEqual([
      text("player.log.title", { title: "Mix", duration: duration(9) }),
      step("One?", `${duration(6)}, ${text("player.log.right", { said: "1" })}`),
      step("Two?", text("player.log.not_matched", { said: "7", answer: "Two" })),
      step("Three?", text("player.log.answer", { answer: "Three" })),
    ]);
  });

  it("counts the steps that do not fit", () => {
    const steps = Array.from({ length: 50 }, () => ({ index: 0, seconds: 45 }));
    const written = sessionText(document, { seconds: 9, steps }, 200);
    expect(written.length).toBeLessThanOrEqual(200);
    const lines = written.split("\n");
    expect(lines.at(-1)).toBe(text("player.log.more", { count: 50 - (lines.length - 2) }));
  });
});
