import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { config } from "../../src/core/config";
import { dataNeeded } from "../../src/replay/input";

// Tests run from the repo root.
const doc = readFileSync(join(process.cwd(), "integration_docs", "REPLAY.md"), "utf8");
const replay = config["web_tools/replay.json"];

// The doc is the dashboard's contract: it changes with the config it describes.
describe("integration_docs/REPLAY.md", () => {
  it("names every message the page sends and takes", () => {
    for (const name of Object.values(replay.messages)) expect(doc).toContain(`\`${name}\``);
  });

  it("names every origin the page takes messages from", () => {
    for (const origin of replay.message_origins) expect(doc).toContain(origin);
  });

  it("names every kind of data the page can ask for", () => {
    for (const kind of Object.keys(dataNeeded([]))) expect(doc).toContain(`\`${kind}\``);
  });

  it("gives the replay page's address", () => {
    const tools = config["web_tools/web_tools.json"];
    expect(doc).toContain(`http://${tools.host}:${tools.port}/replay/`);
  });
});
