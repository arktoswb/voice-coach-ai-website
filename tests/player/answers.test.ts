import { describe, expect, it } from "vitest";
import { config } from "../../src/core/config";
import { isRight } from "../../src/player/answers";

const { answers } = config["content/player.json"];
const [filler] = answers.ignored_words;
const [[sound, meant]] = Object.entries(answers.same_words);
const [[sign, words]] = Object.entries(answers.signs);
const wordOf = (value: number) => Object.entries(answers.numbers).find(([, number]) => number === value)![0];
const scaleOf = (value: number) => Object.entries(answers.scales).find(([, scale]) => scale === value)![0];
const judge = (heard: string, answer: string, text = "Well?") => isRight(heard, { text, answer });

describe("an answer said aloud", () => {
  it.each([
    ["paris", "Paris."],
    [`${filler} paris`, "Paris"],
    ["paris", `${filler} Paris`],
    ["cafe", "Café"],
    ["base ball", "Baseball"],
    [sound, meant],
    [`x ${words}`, `x ${sign}`],
    [filler, filler],
  ])("%s is right for %s", (heard, answer) => {
    expect(judge(heard, answer)).toBe(true);
  });

  it.each([
    ["4", wordOf(4)],
    ["25", `${wordOf(20)}-${wordOf(5)}`],
    ["205", `${wordOf(2)} ${scaleOf(100)} ${wordOf(5)}`],
    ["1984", `${wordOf(19)} ${wordOf(80)}-${wordOf(4)}`],
    ["1,984", `${wordOf(1)} ${scaleOf(1000)} ${wordOf(9)} ${scaleOf(100)} ${wordOf(80)} ${wordOf(4)}`],
    [`5 ${scaleOf(1000)}`, "5000"],
    ["3.5", `${wordOf(3)} point ${wordOf(5)}`],
    ["-5", `minus ${wordOf(5)}`],
  ])("%s is the number %s", (heard, answer) => {
    expect(judge(heard, answer)).toBe(true);
    expect(judge(answer, heard)).toBe(true);
  });

  it("needs none of the question's words", () => {
    const question = "What is the capital of France?";
    expect(judge("paris", "The capital of France is Paris.", question)).toBe(true);
    expect(judge("the capital of france is paris", "Paris", question)).toBe(true);
    expect(judge("france", "The capital of France is Paris.", question)).toBeNull();
    expect(judge("red", "Red", "Is it red or blue?")).toBe(true);
  });

  it("that is a number needs the number only", () => {
    const question = "You have 5 crayons and get 4 more. How many crayons?";
    expect(judge("9 clients", "Nine crayons.", question)).toBe(true);
    expect(judge("number seven", "Seven.")).toBe(true);
    expect(judge("8 crayons", "Nine crayons.", question)).toBe(false);
    for (const word of answers.changing_words) expect(judge(`${word} 9`, "Nine")).not.toBe(true);
  });

  it("needs a word that changes its number, also when the question has it", () => {
    for (const word of answers.value_words) {
      const question = `What is four ${word} nine?`;
      expect(judge("five", `${word} five`, question), word).toBe(false);
      expect(judge(`${word} five`, `${word} five`, question), word).toBe(true);
      expect(judge(`four ${word} nine is ${word} five`, `${word} five`, question), word).toBe(true);
      expect(judge(`${word} five`, "Five", question), word).not.toBe(true);
      expect(judge(`four ${word} nine is five`, "Five", question), word).toBe(true);
    }
    // One that only names what is counted is not needed.
    expect(judge("four", "Four quarters", "How many quarters make a dollar?")).toBe(true);
    expect(judge("fifty", "50%", "What percent is one half?")).toBe(true);
  });

  it("can be one of the question's choices, right or not", () => {
    const question = "Which number is bigger, nine or six?";
    expect(judge("nine", "Nine.", question)).toBe(true);
    expect(judge("six", "Nine.", question)).toBe(false);
    expect(judge("which number is bigger nine or six", "Nine.", question)).toBeNull();
  });

  it.each([
    ["london", "Paris"],
    ["35", "3.5"],
    ["5", "-5"],
    ["cat", "car"],
  ])("%s is not right for %s", (heard, answer) => {
    expect(judge(heard, answer)).toBe(false);
  });

  it("is none when nothing was answered yet", () => {
    expect(judge(filler, "Paris")).toBeNull();
    expect(judge("new", "New York")).toBeNull();
    const talk = Array.from({ length: answers.max_extra_words + 2 }, (_, i) => `word${i}`).join(" ");
    expect(judge(talk, "Paris")).toBeNull();
    expect(judge("paris", "...")).toBeNull();
  });
});
