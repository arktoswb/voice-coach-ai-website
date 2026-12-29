import { describe, expect, it } from "vitest";
import { bundledConfigFiles, CONFIG_FILES, loadConfig } from "../../src/core/config";

describe("config loader", () => {
  it("loads every file under configs/", () => {
    const files = bundledConfigFiles();
    expect(Object.keys(files).sort()).toEqual(Object.keys(CONFIG_FILES).sort());
    expect(() => loadConfig(files)).not.toThrow();
  });

  it("fails on a file without a model", () => {
    expect(() => loadConfig({ ...bundledConfigFiles(), "content/stray.json": {} })).toThrow(
      /content\/stray.json: no model/,
    );
  });

  it("fails on a missing file", () => {
    const files = bundledConfigFiles();
    delete files["content/themes.json"];
    expect(() => loadConfig(files)).toThrow(/content\/themes.json: file missing/);
  });

  it("fails on a theme that names an unknown font", () => {
    const files = structuredClone(bundledConfigFiles()) as Record<string, { themes?: { font: string }[] }>;
    files["content/themes.json"].themes![0].font = "no_such_font";
    expect(() => loadConfig(files)).toThrow(/unknown font no_such_font/);
  });

  it("fails on a phrase that two player commands share", () => {
    const files = structuredClone(bundledConfigFiles()) as Record<
      string,
      { commands: Record<string, { phrases: string[] }> }
    >;
    const { commands } = files["content/player.json"];
    commands.pause.phrases.push(commands.next.phrases[0]);
    expect(() => loadConfig(files)).toThrow(/belongs to one command/);
  });

  it("fails on a website event named as a server event", () => {
    const files = structuredClone(bundledConfigFiles()) as Record<
      string,
      { events?: { name: string }[]; server_events?: string[] }
    >;
    files["telemetry/events.json"].events![0].name = files["telemetry/format.json"].server_events![0];
    expect(() => loadConfig(files)).toThrow(/is a server event name/);
  });
});
