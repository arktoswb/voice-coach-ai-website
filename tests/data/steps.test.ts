import { describe, expect, it } from "vitest";
import { config } from "../../src/core/config";
import {
  added,
  findStep,
  idsAfter,
  measured,
  moved,
  newIds,
  placeOfStep,
  stepped,
  withMedia,
} from "../../src/data/steps";

const { defaults, limits, reps_by, seconds_by } = config["content/artifact_editing.json"];
const names = (steps: { text: string }[]) => steps.map(({ text }) => text);

describe("changes of steps", () => {
  it("move one step, and leave the others in order", () => {
    const steps = ["a", "b", "c"].map((text) => ({ text }));
    expect(names(moved(steps, 0, 1))).toEqual(["b", "a", "c"]);
    expect(names(moved(steps, 2, 1))).toEqual(["a", "c", "b"]);
  });

  it("add a step measured as the others are", () => {
    expect(added([{ text: "a", seconds: 9 }], "b")).toEqual({
      step_kind: "timed",
      steps: [
        { text: "a", seconds: 9 },
        { text: "b", seconds: defaults.seconds },
      ],
    });
    expect(added([{ text: "a", answer: "x" }], "b").steps[1]).toEqual({ text: "b" });
  });

  it("measure steps another way, with the amounts they had", () => {
    const steps = [
      { text: "a", seconds: 9, answer: "x" },
      { text: "b", seconds: 8 },
    ];
    expect(measured(steps, "counted", [{ reps: 4 }])).toEqual({
      step_kind: "counted",
      steps: [
        { text: "a", reps: 4, answer: "x" },
        { text: "b", reps: defaults.reps },
      ],
    });
    expect(measured(steps, "unmeasured").steps).toEqual([{ text: "a", answer: "x" }, { text: "b" }]);
  });

  it("change an amount by one press, within the limits", () => {
    expect(stepped({ text: "a", reps: 1 }, 1)).toEqual({ reps: 1 + reps_by });
    expect(stepped({ text: "a", reps: 1 }, -1)).toBeNull();
    expect(stepped({ text: "a", reps: limits.max_reps }, 1)).toBeNull();
    for (const { from, by } of seconds_by.slice(1))
      expect(stepped({ text: "a", seconds: from }, 1)).toEqual({ seconds: from + by });
  });
});

describe("images of steps", () => {
  const media = { id: "m_1", kind: "image" as const };
  const steps = ["a", "rest", "b", "rest"].map((text) => ({ text }));

  it("stay when steps are measured another way", () => {
    expect(measured([{ text: "a", seconds: 9, media }], "unmeasured").steps).toEqual([{ text: "a", media }]);
  });

  it("go to the step they were drawn for, wherever it is by then", () => {
    const place = placeOfStep(steps, 3);
    expect(findStep([steps[1], steps[3], steps[0]], place)).toBe(1);
    // One of the two is gone: the closest to where it was.
    expect(findStep([steps[0], steps[2], steps[1]], place)).toBe(2);
    expect(findStep([steps[0]], place)).toBeNull();
    expect(withMedia(steps, place, media).map((step) => "media" in step)).toEqual([false, false, false, true]);
    expect(withMedia([steps[0]], place, media)).toEqual([steps[0]]);
  });
});

describe("ids of steps changed outside the editor", () => {
  const steps = [
    { text: "a", reps: 1 },
    { text: "a", reps: 2 },
    { text: "b", reps: 3 },
  ];
  const ids = newIds(steps.length);
  const after = (next: typeof steps) => idsAfter({ ids, steps }, next);

  it("stay with the same steps, read again or in another order", () => {
    expect(after(structuredClone(steps))).toEqual(ids);
    expect(after([steps[2], steps[1], steps[0]])).toEqual([ids[2], ids[1], ids[0]]);
  });

  it("stay with a step whose amount or name changed", () => {
    expect(after([steps[0], steps[1], { text: "b", reps: 9 }])).toEqual(ids);
    expect(after([steps[0], { text: "c", reps: 2 }, steps[2]])).toEqual(ids);
  });

  it("are new for new steps, and never given twice", () => {
    const next = after([...steps, { text: "a", reps: 1 }]);
    expect(next.slice(0, 3)).toEqual(ids);
    expect(new Set([...next, ...newIds(1)]).size).toBe(5);
    expect(after([steps[2]])).toEqual([ids[2]]);
  });
});
