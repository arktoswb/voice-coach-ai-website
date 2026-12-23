import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveApp } from "../../src/app/LiveApp";
import { config } from "../../src/core/config";
import { text } from "../../src/core/text";
import { allThemes } from "../../src/theme/themes";

const service = config["system/service.json"];

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/health"))
        return new Response(
          JSON.stringify({ api_version: service.api_version, accepted_api_versions: [service.api_version] }),
        );
      return new Response(JSON.stringify({ accepted: [], rejected: [] }));
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("app shell", () => {
  it("checks the service on the first screen", async () => {
    render(<LiveApp />);
    expect(await screen.findByText(text("welcome.connected", { version: service.api_version }))).toBeTruthy();
  });

  it("opens the user menu, picks a theme, and keeps it", async () => {
    const { container } = render(<LiveApp />);
    const app = container.querySelector(".app")!;
    fireEvent.click(screen.getByRole("button", { name: text("header.open_menu") }));
    fireEvent.click(
      screen.getByRole("button", { name: config["content/user_menu.json"].items.find((i) => i.id === "theme")!.label }),
    );

    const other = allThemes.find((t) => t.id !== config["content/themes.json"].default)!;
    fireEvent.click(await screen.findByRole("radio", { name: other.name }));
    expect(app.className).toContain(`theme-${other.id}`);
    expect(localStorage.getItem(config["system/shell.json"].theme_storage_key)).toBe(other.id);
    expect(screen.getByRole("radio", { name: other.name }).getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: text("theme_picker.done") }));
    await waitFor(() => expect(screen.queryByRole("radiogroup")).toBeNull());
  });

  it("opens the theme picker with focus on the selected theme", async () => {
    const selected = allThemes.at(-1)!;
    localStorage.setItem(config["system/shell.json"].theme_storage_key, selected.id);
    render(<LiveApp />);
    fireEvent.click(screen.getByRole("button", { name: text("header.open_menu") }));
    fireEvent.click(
      screen.getByRole("button", { name: config["content/user_menu.json"].items.find((i) => i.id === "theme")!.label }),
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
});
