// The themes tool's working copy of configs/content/themes.json: checked by the same
// loader the app uses, with every other config as bundled, then turned into the same
// stylesheet the app installs. An invalid draft keeps the last valid stylesheet.

import { bundledConfigFiles, config, loadConfig, type ThemesConfig } from "../../src/core/config";
import { themeStylesText } from "../../src/theme/themes";

export type Draft = ThemesConfig;

export const bundledThemes: ThemesConfig = config["content/themes.json"];

/** A deep copy, so edits never touch the bundled config. */
export function copyThemes(themes: ThemesConfig): Draft {
  return structuredClone(themes);
}

export type Checked = { ok: true; themes: ThemesConfig; css: string } | { ok: false; errors: string };

/** The draft's stylesheet, or why the draft is not a valid themes.json. */
export function checkDraft(draft: Draft): Checked {
  try {
    const loaded = loadConfig({ ...bundledConfigFiles(), "content/themes.json": draft });
    const themes = loaded["content/themes.json"];
    return { ok: true, themes, css: themeStylesText(themes) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, errors: message.replace(/^Bad configs:\n/, "") };
  }
}

/** The draft as a file to paste into configs/content/themes.json. */
export function draftJson(draft: Draft): string {
  return `${JSON.stringify(draft, null, 2)}\n`;
}

/** Opacities typed as text, such as "90, 60, 5". Anything that is not a number stays, so the check names it. */
export function parseAlphas(raw: string): number[] {
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .map(Number);
}

/** A color reference typed as text: empty means none. */
export function parseColorRef(raw: string): string | null {
  const value = raw.trim();
  return value === "" ? null : value;
}
