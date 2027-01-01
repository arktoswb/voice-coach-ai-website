import { describe, expect, it } from "vitest";
import { config, THEME_SLOTS } from "../../src/core/config";
import { buildThemeCss, resolveColor, themeVariables } from "../../src/theme/themeCss";
import { themeById } from "../../src/theme/themes";

const themes = config["content/themes.json"];
const fonts = config["content/fonts.json"];

describe("theme variables", () => {
  for (const theme of themes.themes) {
    it(`${theme.id} has every slot and opacity`, () => {
      const vars = themeVariables(theme, themes, fonts);
      // An icon alpha named as a slot, such as icon, takes that slot's variable.
      for (const slot of THEME_SLOTS)
        if (!(slot in themes.icon_alphas)) expect(vars[`--theme-${slot.replace(/_/g, "-")}`]).toBe(theme.colors[slot]);
      for (const [slot, percents] of Object.entries(themes.alphas))
        for (const percent of percents) {
          const name = `--theme-${slot.replace(/_/g, "-")}-${String(percent).padStart(2, "0")}`;
          expect(vars[name]).toMatch(new RegExp(`^rgba\\(\\d+, \\d+, \\d+, ${percent / 100}\\)$`));
        }
      for (const name of Object.keys(themes.icon_alphas)) expect(vars[`--theme-${name}`]).toBeDefined();
      expect(vars["--theme-font"]).toBe(fonts.fonts[theme.font].stack);
    });
  }

  it("leaves the line and selection colors unset in a theme without them", () => {
    const theme = { ...themes.themes[0], border: undefined, selection: undefined };
    const plain = themeVariables(theme, themes, fonts);
    expect([plain["--theme-border"], plain["--theme-selection"]]).toEqual(["initial", "initial"]);
    const { bg } = theme.colors;
    const own = themeVariables({ ...theme, border: "component_100", selection: bg }, themes, fonts);
    expect(own["--theme-border"]).toBe(resolveColor(theme, "component_100"));
    expect(own["--theme-selection"]).toBe(bg);
  });

  it("turns a slot at an opacity into rgba", () => {
    const theme = themes.themes[0];
    const hex = theme.colors.component;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    expect(resolveColor(theme, "component_10")).toBe(`rgba(${r}, ${g}, ${b}, 0.1)`);
    expect(resolveColor(theme, null)).toBe("transparent");
    expect(() => resolveColor(theme, "nothing_10")).toThrow();
  });

  it("writes a class per theme and a font face per bundled file", () => {
    const css = buildThemeCss(themes, fonts);
    for (const theme of themes.themes) expect(css).toContain(`.theme-${theme.id} {`);
    const used = new Set(themes.themes.map((t) => t.font));
    for (const name of used)
      for (const file of Object.values(fonts.fonts[name].files)) expect(css).toContain(`url("${file}")`);
  });

  it("falls back to the default theme for an unknown id", () => {
    expect(themeById("retired").id).toBe(themes.default);
    expect(themeById(themes.themes.at(-1)!.id).id).toBe(themes.themes.at(-1)!.id);
  });
});
