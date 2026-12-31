import { describe, expect, it } from "vitest";
import { config, PLAYER_ISSUES, type PlayerCommand } from "../../src/core/config";
import { text } from "../../src/core/text";
import { once, commandIn, wordFor } from "../../src/player/commands";

const { commands, listening } = config["content/player.json"];
const all = Object.entries(commands) as [PlayerCommand, (typeof commands)["pause"]][];

describe("voice commands", () => {
  it("finds every phrase of the config, in the state it counts in", () => {
    for (const [command, { when, phrases }] of all)
      for (const phrase of phrases) {
        const heard = `${phrase[0].toUpperCase()}${phrase.slice(1)}.`;
        expect(commandIn(heard, false), phrase).toBe(when === "paused" ? null : command);
        expect(commandIn(heard, true), phrase).toBe(when === "playing" ? null : command);
      }
  });

  it("takes the last command said", () => {
    expect(commandIn(`${wordFor("pause")} no ${wordFor("next")}`, false)).toBe("next");
    expect(commandIn(`${wordFor("next")} no ${wordFor("pause")}`, false)).toBe("pause");
  });

  it("takes whole words only, and no command from talk", () => {
    expect(commandIn(`x${wordFor("next")}`, false)).toBeNull();
    const talk = Array.from({ length: listening.max_command_words }, () => "word").join(" ");
    expect(commandIn(`${talk} ${wordFor("next")}`, false)).toBeNull();
    expect(commandIn("", false)).toBeNull();
  });
});

describe("player problems", () => {
  it("each have a message, and a value of the events of their start and end", () => {
    for (const name of ["player_issue", "player_issue_resolved"]) {
      const event = config["telemetry/events.json"].events.find((e) => e.name === name)!;
      expect([...event.fields.issue.values!].sort()).toEqual([...PLAYER_ISSUES].sort());
    }
    for (const issue of PLAYER_ISSUES) expect(text(`player.issues.${issue}`)).toBeTruthy();
  });
});

describe("words heard twice", () => {
  it.each([
    ["Six six.", "Six"],
    ["next step Next step", "next step"],
    ["six seven", "six seven"],
    ["six", "six"],
    ["", ""],
  ])("%s is %s", (heard, said) => {
    expect(once(heard)).toBe(said);
  });
});
