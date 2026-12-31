// Compares an answer said aloud with the step's own, word for word, after writing both the
// same way: numbers as digits, words that sound alike as one, and words that add nothing,
// as in "I think it's", left out. The words are in configs/content/player.json.

import { config } from "../core/config";
import { wordsOf } from "./commands";

const { answers } = config["content/player.json"];
const ignored = new Set(answers.ignored_words);
const changing = new Set(answers.changing_words);
const valued = new Set(answers.value_words);
const isNumber = (word: string) => /^\d+$/.test(word);

/** Numbers in words, or half in words, as digits: "two hundred five" and "2 hundred 5" are both 205. */
function inDigits(words: string[]): string[] {
  const result: string[] = [];
  let number: { total: number; part: number; /** What is still less than this belongs to it. */ room: number } | null =
    null;
  const end = () => {
    if (number) result.push(String(number.total + number.part));
    number = null;
  };
  for (const word of words) {
    const scale = Object.hasOwn(answers.scales, word) ? answers.scales[word] : undefined;
    const value = Object.hasOwn(answers.numbers, word)
      ? answers.numbers[word]
      : /^\d+$/.test(word)
        ? Number(word)
        : undefined;
    if (scale !== undefined) {
      number ??= { total: 0, part: 0, room: 0 };
      const scaled: number = (number.part || 1) * scale;
      // Hundreds are a part of the thousands that may follow them.
      if (scale === 100) number = { total: number.total, part: scaled, room: scale };
      else number = { total: number.total + scaled, part: 0, room: scale };
    } else if (value !== undefined) {
      // In words, twenty may have a unit after it.
      const room = value >= 20 && Object.hasOwn(answers.numbers, word) ? 10 : 0;
      if (number && value > 0 && value < number.room) number = { total: number.total, part: number.part + value, room };
      else {
        end();
        number = { total: 0, part: value, room };
      }
    } else {
      end();
      result.push(word);
    }
  }
  end();
  return result;
}

function normal(said: string): { all: string[]; telling: string[] } {
  // Accents are left out: speech recognition does not always write them.
  let written = said.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  for (const [sign, words] of Object.entries(answers.signs)) written = written.replaceAll(sign, ` ${words} `);
  written = written
    .replace(/(\d),(?=\d{3}(?!\d))/g, "$1")
    .replace(/(\d)\.(?=\d)/g, "$1 point ")
    .replace(/(^|\s)[-\u2212]\s?(?=\d)/g, " minus ");
  const words = wordsOf(written).map((word) =>
    Object.hasOwn(answers.same_words, word) ? answers.same_words[word] : word,
  );
  return { all: inDigits(words), telling: inDigits(words.filter((word) => !ignored.has(word))) };
}

/**
 * Whether what was heard is the step's answer. Null when it is no answer at all: words that
 * say nothing, the question said again, a talk, or the first words of the answer.
 */
export function isRight(heard: string, step: { text: string; answer: string }): boolean | null {
  const [said, right, question] = [normal(heard), normal(step.answer), normal(step.text)];
  // Joined, so "base ball" is "baseball" and "nineteen eighty four" is 1984.
  const same = (a: string[], b: string[]) => a.length > 0 && a.join("") === b.join("");
  // "Paris" answers "The capital of France is Paris": the question's words tell nothing.
  const asked = new Set(question.telling);
  // But "minus five" is not "five", though the question has a minus too.
  const isNew = (word: string | undefined) => word !== undefined && !asked.has(word);
  const news = (words: string[]) =>
    words.filter((word, at) => isNew(word) || (valued.has(word) && (isNew(words[at - 1]) || isNew(words[at + 1]))));
  if (same(right.all, said.all) || same(right.telling, said.telling) || same(news(right.telling), news(said.telling)))
    return true;
  if (right.all.length === 0) return null;
  const told = news(said.telling);
  const wanted = news(right.telling);
  // "Which is bigger, nine or six?": an answer in the question's own words is a choice of them.
  const isChoice = wanted.length === 0 && said.telling.length > 0 && said.telling.length <= right.telling.length;
  if (!isChoice && (told.length === 0 || told.length > right.telling.length + answers.max_extra_words)) return null;
  // The word after a number is often misheard: "nine clients" for "nine crayons".
  if (wanted.every(isNumber) && same(wanted, told.filter(isNumber)) && !told.some((word) => changing.has(word)))
    return true;
  return right.telling.join("").startsWith(said.telling.join("")) ? null : false;
}
