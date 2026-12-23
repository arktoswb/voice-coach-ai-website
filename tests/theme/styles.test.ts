import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { config } from "../../src/core/config";
import { themeVariables } from "../../src/theme/themeCss";

// Tests run from the repo root.
const folder = join(process.cwd(), "src", "styles");
const sheets = readdirSync(folder)
  .filter((name) => name.endsWith(".css"))
  .map((name) => ({ name, css: readFileSync(join(folder, name), "utf8").replace(/\/\*[\s\S]*?\*\//g, "") }));

/** Fixed on purpose: iOS zooms into a field with smaller text. */
const EXCEPTIONS = ["base.css font-size: max(16px, 1em)"];

describe("the website's stylesheets", () => {
  it("take font sizes and corners from the theme", () => {
    const fixed = sheets.flatMap(({ name, css }) =>
      [...css.matchAll(/(font|font-size|border(?:-[a-z]+)*-radius)\s*:\s*([^;}]+)/g)]
        .filter(([, , value]) => /\d(px|r?em|pt)\b/.test(value.replace(/var\([^)]*\)/g, "")))
        .map(([, property, value]) => `${name} ${property}: ${value.trim()}`),
    );
    expect(fixed.filter((rule) => !EXCEPTIONS.includes(rule))).toEqual([]);
  });

  it("use only variables that every theme has", () => {
    const themes = config["content/themes.json"];
    const used = new Set(sheets.flatMap(({ css }) => [...css.matchAll(/var\((--theme-[a-z0-9-]+)/g)].map((m) => m[1])));
    for (const theme of themes.themes) {
      const made = themeVariables(theme, themes, config["content/fonts.json"]);
      expect([...used].filter((name) => !(name in made))).toEqual([]);
    }
  });
});
