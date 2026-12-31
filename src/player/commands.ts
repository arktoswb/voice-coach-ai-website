// Finds a command of configs/content/player.json in what speech recognition heard.

import { config, type PlayerCommand } from "../core/config";

const { commands, listening } = config["content/player.json"];

/** Words as they are compared: lowercase, with no punctuation. */
export const wordsOf = (heard: string): string[] =>
  heard
    .toLowerCase()
    .replace(/['\u2019]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * The command in what was heard, or null. The last one said wins, as in "wait, no, next".
 * Many words are talk or an answer, not a command, whatever words are in them.
 */
export function commandIn(heard: string, paused: boolean): PlayerCommand | null {
  const words = wordsOf(heard);
  if (words.length > listening.max_command_words) return null;
  const said = ` ${words.join(" ")} `;
  let found: { command: PlayerCommand; end: number } | null = null;
  for (const [command, { when, phrases }] of Object.entries(commands)) {
    if (when !== "any" && (when === "paused") !== paused) continue;
    for (const phrase of phrases) {
      const wanted = ` ${wordsOf(phrase).join(" ")} `;
      const at = said.lastIndexOf(wanted);
      if (at >= 0 && at + wanted.length > (found?.end ?? 0))
        found = { command: command as PlayerCommand, end: at + wanted.length };
    }
  }
  return found?.command ?? null;
}

/** The word the coach and the screen tell the user to say for a command. */
export const wordFor = (command: PlayerCommand): string => commands[command].phrases[0];

/** What was said, when it was heard twice: "Six" for "Six six". See repeater.ts. */
export function once(heard: string): string {
  const parts = heard.split(/\s+/).filter(Boolean);
  const half = parts.length / 2;
  const [first, second] = [parts.slice(0, half).join(" "), parts.slice(half).join(" ")];
  const same = parts.length > 0 && parts.length % 2 === 0 && wordsOf(first).join(" ") === wordsOf(second).join(" ");
  return same ? first : heard;
}

/** Numbers heard twice can be written as one: "9" for "99". */
export const onceInDigits = (heard: string): string => heard.replace(/^(\d+)\1[.!]?$/, "$1");
