import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { text } from "../../src/core/text";
import { bundledThemes, checkDraft, copyThemes, parseAlphas } from "../../web_tools/themes/draft";
import { ThemesPage } from "../../web_tools/themes/ThemesPage";

afterEach(cleanup);

const first = bundledThemes.themes.find((t) => t.id === bundledThemes.default)!;
const other = bundledThemes.themes.find((t) => t.id !== bundledThemes.default)!;
const css = (container: HTMLElement) => container.querySelector("style")!.textContent!;
/** An editor field by its label: the first, for a label such as bg that also names an opacity list. */
const field = (container: HTMLElement, label: string) =>
  within(container.querySelector<HTMLElement>(".themes-editor")!).getAllByText(label)[0].closest("label")!;

describe("themes draft", () => {
  it("checks the bundled file as valid, with the stylesheet the app installs", () => {
    const checked = checkDraft(copyThemes(bundledThemes));
    expect(checked.ok && checked.css).toContain(`.theme-${first.id} {`);
  });

  it("names what is wrong with a bad draft", () => {
    const draft = copyThemes(bundledThemes);
    draft.themes[0].colors.bg = "red";
    draft.themes[0].font_sizes.body = NaN;
    const checked = checkDraft(draft);
    expect(checked.ok).toBe(false);
    expect(!checked.ok && checked.errors).toMatch(/bg/);
  });

  it("names a color reference to a slot that does not exist", () => {
    const draft = copyThemes(bundledThemes);
    draft.themes[0].action_card.border = "nothing_10";
    expect(checkDraft(draft).ok).toBe(false);
  });

  it("reads typed opacities, keeping what is not a number for the check to name", () => {
    expect(parseAlphas("90, 60,5, ")).toEqual([90, 60, 5]);
    expect(parseAlphas("90, x")[1]).toBeNaN();
  });
});

describe("themes page", () => {
  it("draws an edited color at once, and keeps the last valid one while the edit is not valid", () => {
    const { container } = render(<ThemesPage />);
    const hex = within(field(container, "bg")).getByRole("textbox");

    fireEvent.change(hex, { target: { value: "#123456" } });
    expect(css(container)).toContain("--theme-bg: #123456;");
    expect(screen.getByText(text("themes_tool.edited"))).toBeTruthy();

    fireEvent.change(hex, { target: { value: "#12" } });
    expect(css(container)).toContain("--theme-bg: #123456;");
    expect(container.querySelector(".themes-error")).toBeTruthy();

    fireEvent.click(screen.getByText(text("themes_tool.reset")));
    expect(css(container)).toContain(`--theme-bg: ${first.colors.bg};`);
    expect(container.querySelector(".themes-error")).toBeNull();
  });

  it("edits the theme picked in its tabs, and shows it in the app", () => {
    const { container } = render(<ThemesPage />);
    fireEvent.click(screen.getByRole("tab", { name: other.name }));
    expect(container.querySelector(".app")!.className).toContain(`theme-${other.id}`);
    fireEvent.change(within(field(container, "title")).getByRole("spinbutton"), { target: { value: "30" } });
    const block = css(container).split(`.theme-${other.id} {`)[1];
    expect(block).toContain("--theme-font-size-title: 30px;");
  });

  it("draws every variable of the theme in the specimen", () => {
    const { container } = render(<ThemesPage />);
    const specimen = container.querySelector(".themes-specimen")!;
    expect(within(specimen as HTMLElement).getByText("highlight-tile")).toBeTruthy();
    expect(within(specimen as HTMLElement).getByText("action-card-frame-on")).toBeTruthy();
  });
});
