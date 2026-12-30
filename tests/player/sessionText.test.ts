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

  it("gives the score of a quiz, but only when an answer was right", () => {
    const quiz = {
      ...document,
      steps: [{ text: "One?", answer: "1" }, { text: "Two?", answer: "2" }, { text: "Rest" }],
    };
    const steps = [
      { index: 0, seconds: 0, right: true as const },
      { index: 1, seconds: 0 },
      { index: 2, seconds: 0 },
    ];
    const head = text("player.log.title", { title: "Mix", duration: duration(9) });
    expect(sessionText(quiz, { seconds: 9, steps }, LONG).split("\n")).toEqual([
      head,
      text("player.log.score", { right: 1, total: 2 }),
      step("One?", text("player.log.right")),
      "Two?",
      "Rest",
    ]);
    expect(sessionText(quiz, { seconds: 9, steps: steps.slice(1) }, LONG).split("\n")).toEqual([head, "Two?", "Rest"]);
  });

  it("counts the steps that do not fit", () => {
    const steps = Array.from({ length: 50 }, () => ({ index: 0, seconds: 45 }));
    const written = sessionText(document, { seconds: 9, steps }, 200);
    expect(written.length).toBeLessThanOrEqual(200);
    const lines = written.split("\n");
    expect(lines.at(-1)).toBe(text("player.log.more", { count: 50 - (lines.length - 2) }));
  });
});
