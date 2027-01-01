// Turns configs/content/themes.json and fonts.json into CSS: one .theme-<id> class of
// variables per theme, and the @font-face rules of the fonts they name. Every
// stylesheet colors through these variables, so an element shows a theme by wearing
// its class, which is how the theme picker's rows preview their own themes.
//
// Variable names follow the slots: --theme-window-text, and --theme-text-60 for text
// at 60%, two digits as in --theme-component-08.

import { THEME_SLOTS, type FontsConfig, type Theme, type ThemesConfig } from "../core/config";

function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function withAlpha(hex: string, percent: number): string {
  const [r, g, b] = rgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${percent / 100})`;
}

const slotVar = (slot: string) => `--theme-${slot.replace(/_/g, "-")}`;
const alphaSuffix = (percent: number) => String(percent).padStart(2, "0");

/** A color reference from a theme: #rrggbb, a slot at an opacity such as component_10, or null. */
export function resolveColor(theme: Theme, ref: string | null | undefined): string {
  if (!ref) return "transparent";
  if (ref.startsWith("#")) return ref;
  const match = ref.match(/^([a-z_]+)_(\d{1,3})$/);
  const slot = match?.[1] as keyof Theme["colors"] | undefined;
  if (!match || !slot || !(slot in theme.colors)) throw new Error(`Theme ${theme.id}: bad color ${ref}`);
  return withAlpha(theme.colors[slot], Number(match[2]));
}

/** The variables of one theme, by name. */
export function themeVariables(theme: Theme, themes: ThemesConfig, fonts: FontsConfig): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const slot of THEME_SLOTS) vars[slotVar(slot)] = theme.colors[slot];
  for (const [slot, percents] of Object.entries(themes.alphas) as [keyof Theme["colors"], number[]][])
    for (const percent of percents)
      vars[`${slotVar(slot)}-${alphaSuffix(percent)}`] = withAlpha(theme.colors[slot], percent);
  // The icon variables replace the bare --theme-icon slot with its alpha, as the mobile app has them.
  for (const [name, percent] of Object.entries(themes.icon_alphas))
    vars[`--theme-${name}`] = withAlpha(theme.colors.icon, percent);

  vars["--theme-error"] = themes.error.color;
  vars["--theme-error-bg"] = withAlpha(themes.error.color, themes.error.bg_alpha);
  // A theme with its own line color has full lines, around an error too.
  vars["--theme-error-border"] = theme.border
    ? themes.error.color
    : withAlpha(themes.error.color, themes.error.border_alpha);

  vars["--theme-font"] = fonts.fonts[theme.font].stack;
  vars["--theme-font-size-small"] = `${theme.font_sizes.small}px`;
  vars["--theme-font-size-body"] = `${theme.font_sizes.body}px`;
  vars["--theme-font-size-title"] = `${theme.font_sizes.title}px`;

  const shape = theme.shape;
  vars["--theme-control-radius"] = `${shape.control_radius}px`;
  vars["--theme-panel-radius"] = `${shape.panel_radius}px`;
  vars["--theme-control-padding"] = `${shape.control_padding_y}px ${shape.control_padding_x}px`;

  vars["--theme-round-radius"] = `${shape.round_radius_percent}%`;

  // "initial" leaves a variable unset, so a stylesheet's fallback applies, also inside an element of a theme that sets it.
  vars["--theme-border"] = theme.border ? resolveColor(theme, theme.border) : "initial";
  vars["--theme-selection"] = theme.selection ?? "initial";

  const card = theme.action_card;
  vars["--theme-action-card-radius"] = `${card.radius}px`;
  vars["--theme-action-card-tile-radius"] = `${card.tile_radius}px`;
  vars["--theme-action-card-border"] = resolveColor(theme, card.border);
  vars["--theme-action-card-fill"] = resolveColor(theme, card.fill);
  vars["--theme-action-card-frame-color"] =
    card.frame === "none" ? "transparent" : resolveColor(theme, card.frame_color);
  // 1 draws the frame, 0 hides it: a theme is variables only, and the stylesheet keeps the frame's shape.
  vars["--theme-action-card-frame-on"] = card.frame === "none" ? "0" : "1";
  return vars;
}

function fontFaces(themes: ThemesConfig, fonts: FontsConfig): string[] {
  const used = new Set(themes.themes.map((t) => t.font));
  const rules: string[] = [];
  for (const name of used) {
    const font = fonts.fonts[name];
    if (!font.family) continue;
    for (const [weight, file] of Object.entries(font.files))
      rules.push(
        `@font-face { font-family: "${font.family}"; src: url("${file}") format("truetype"); font-weight: ${weight}; font-style: normal; font-display: swap; }`,
      );
  }
  return rules;
}

/** The whole stylesheet: font faces, then one class per theme. */
export function buildThemeCss(themes: ThemesConfig, fonts: FontsConfig): string {
  const rules = fontFaces(themes, fonts);
  for (const theme of themes.themes) {
    const body = Object.entries(themeVariables(theme, themes, fonts))
      .map(([name, value]) => `  ${name}: ${value};`)
      .join("\n");
    rules.push(`.theme-${theme.id} {\n${body}\n}`);
  }
  return rules.join("\n\n");
}

/** The class an element wears to show a theme. */
export function themeClass(theme: Theme): string {
  return `theme-${theme.id}`;
}
