import { config, type Theme, type ThemesConfig } from "../core/config";
import { buildThemeCss } from "./themeCss";

const themes = config["content/themes.json"];

export const allThemes: readonly Theme[] = themes.themes;

/** The theme with this id, or the default for an unknown or retired one. */
export function themeById(id: string | null | undefined): Theme {
  return themes.themes.find((t) => t.id === id) ?? themes.themes.find((t) => t.id === themes.default)!;
}

/** The theme kept in the browser before login. Login reads the user's setting instead. */
export function storedThemeId(): string {
  try {
    return themeById(localStorage.getItem(config["system/shell.json"].theme_storage_key)).id;
  } catch {
    return themes.default;
  }
}

export function storeThemeId(id: string): void {
  try {
    localStorage.setItem(config["system/shell.json"].theme_storage_key, id);
  } catch {
    // Blocked storage only loses the choice on refresh.
  }
}

/** The theme classes and the shell's timing variables, as one stylesheet. The themes
 * tool passes its edited themes; the app the bundled ones. */
export function themeStylesText(from: ThemesConfig = themes): string {
  const shell = config["system/shell.json"];
  return `${buildThemeCss(from, config["content/fonts.json"])}\n\n:root {\n  --overlay-ms: ${shell.overlay_transition_ms}ms;\n}\n`;
}

/** Adds the theme stylesheet to the page, once, before the first render. */
export function installThemeStyles(doc: Document = document): void {
  if (doc.getElementById("theme-variables")) return;
  const style = doc.createElement("style");
  style.id = "theme-variables";
  style.textContent = themeStylesText();
  doc.head.appendChild(style);
}
