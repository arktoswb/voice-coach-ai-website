import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveApp } from "../../src/app/LiveApp";
import { config } from "../../src/core/config";
import { text } from "../../src/core/text";
import { allThemes } from "../../src/theme/themes";

const service = config["system/service.json"];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/users")) return new Response(JSON.stringify({ users: [] }));
      return new Response(JSON.stringify({ accepted: [], rejected: [] }));
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("app shell", () => {
  it("names the API versions when the service does not know this one", async () => {
    const accepted = ["98.0.0", "99.0.0"];
    const error = { code: "api_version_unknown", message: "Unknown.", accepted_api_versions: accepted };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error }), { status: 400 })),
    );
    render(<LiveApp />);
    const message = text("errors.version_unknown", { version: service.api_version, accepted: accepted.join(", ") });
    expect(await screen.findByText(message)).toBeTruthy();
  });

  it("opens the user menu, picks a theme, and keeps it", async () => {
    const { container } = render(<LiveApp />);
    const app = container.querySelector(".app")!;
    fireEvent.click(screen.getByRole("button", { name: text("header.open_menu") }));
    fireEvent.click(
      screen.getByRole("button", {
        name: config["content/user_menu.json"].items.find((i) => i.id === "settings")!.label,
      }),
    );

    const other = allThemes.find((t) => t.id !== config["content/themes.json"].default)!;
    fireEvent.click(await screen.findByRole("radio", { name: other.name }));
    expect(app.className).toContain(`theme-${other.id}`);
    expect(localStorage.getItem(config["system/shell.json"].theme_storage_key)).toBe(other.id);
    expect(screen.getByRole("radio", { name: other.name }).getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: text("settings.done") }));
    await waitFor(() => expect(screen.queryByRole("radiogroup")).toBeNull());
  });

  it("opens the theme picker with focus on the selected theme", async () => {
    const selected = allThemes.at(-1)!;
    localStorage.setItem(config["system/shell.json"].theme_storage_key, selected.id);
    render(<LiveApp />);
    fireEvent.click(screen.getByRole("button", { name: text("header.open_menu") }));
    fireEvent.click(
      screen.getByRole("button", {
        name: config["content/user_menu.json"].items.find((i) => i.id === "settings")!.label,
      }),
    );
    const row = await screen.findByRole("radio", { name: selected.name });
    expect(row.getAttribute("aria-checked")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(row));
  });

  it("closes the user menu with Escape", async () => {
    render(<LiveApp />);
    fireEvent.click(screen.getByRole("button", { name: text("header.open_menu") }));
    expect(screen.getByRole("dialog", { name: text("user_menu.title") })).toBeTruthy();
    act(() => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: text("user_menu.title") })).toBeNull());
  });

  it("shows the font license notice", () => {
    render(<LiveApp />);
    fireEvent.click(screen.getByRole("button", { name: text("header.open_menu") }));
    fireEvent.click(
      screen.getByRole("button", {
        name: config["content/user_menu.json"].items.find((i) => i.id === "licenses")!.label,
      }),
    );
    for (const font of Object.values(config["content/fonts.json"].fonts).filter((f) => f.license))
      expect(screen.getByText(font.license!.copyright)).toBeTruthy();
  });

  describe("the settings of an app", () => {
    const { settings_panel_min_width: wide } = config["system/shell.json"];
    const settingsRow = () =>
      screen.queryByRole("button", {
        name: config["content/user_menu.json"].items.find((i) => i.id === "settings")!.label,
      });
    const draw = (width: number) => {
      vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(width);
      render(<LiveApp />);
      fireEvent.click(screen.getByRole("button", { name: text("header.open_menu") }));
    };
    afterEach(() => vi.restoreAllMocks());

    it("are in a panel when it is wide, with no row in the menu", () => {
      draw(wide);
      const panel = within(screen.getByRole("complementary", { name: text("settings.title") }));
      expect(settingsRow()).toBeNull();
      // The panel has the menu button, so there is no header.
      expect(screen.queryByRole("banner")).toBeNull();
      expect(panel.getByRole("button", { name: text("header.open_menu") })).toBeTruthy();
      const other = allThemes.find((t) => t.id !== config["content/themes.json"].default)!;
      fireEvent.click(panel.getByRole("radio", { name: other.name }));
      expect(panel.getByRole("radio", { name: other.name }).getAttribute("aria-checked")).toBe("true");
      // The voice is a logged-in user's.
      expect(panel.queryByRole("radiogroup", { name: text("settings.voice") })).toBeNull();
    });

    it("open from the menu when it is narrower", () => {
      draw(wide - 1);
      expect(screen.queryByRole("complementary")).toBeNull();
      expect(screen.getByRole("banner")).toBeTruthy();
      expect(settingsRow()).not.toBeNull();
    });
  });
});
