import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppContext, replayActions } from "../../src/app/AppContext";
import { initialState } from "../../src/app/state";
import { replayApi } from "../../src/core/api";
import { config } from "../../src/core/config";
import { replayData } from "../../src/data/replay";
import { useModal } from "../../src/shell/useModal";
import { replayTelemetry } from "../../src/telemetry/telemetry";

afterEach(cleanup);

/** A modal with a close button hidden as on a desktop, then two visible buttons. */
function Modal({ name, onClose }: { name: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, true, onClose);
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label={name}>
      <div style={{ display: "none" }}>
        <button type="button">{`${name} hidden close`}</button>
      </div>
      <button type="button">{`${name} first`}</button>
      <button type="button">{`${name} last`}</button>
    </div>
  );
}

function App({ modals }: { modals: { name: string; onClose: () => void }[] }) {
  const state = initialState(config["content/themes.json"].default);
  const value = {
    mode: "live" as const,
    state,
    actions: replayActions,
    data: replayData({}, state),
    api: replayApi,
    telemetry: replayTelemetry,
  };
  return (
    <AppContext.Provider value={value}>
      <button type="button">behind</button>
      {modals.map((m) => (
        <Modal key={m.name} {...m} />
      ))}
    </AppContext.Provider>
  );
}

const tab = (shiftKey = false) => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Tab", shiftKey });

describe("modal focus", () => {
  it("starts on the first control that shows", () => {
    render(<App modals={[{ name: "menu", onClose: vi.fn() }]} />);
    expect(document.activeElement).toBe(screen.getByText("menu first"));
  });

  it("opens without scrolling, which would make the app jump while the dialog moves in", () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    try {
      render(<App modals={[{ name: "menu", onClose: vi.fn() }]} />);
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    } finally {
      focus.mockRestore();
    }
  });

  it("keeps Tab and Shift+Tab inside the dialog", () => {
    render(<App modals={[{ name: "menu", onClose: vi.fn() }]} />);
    screen.getByText("menu last").focus();
    tab();
    expect(document.activeElement).toBe(screen.getByText("menu first"));
    tab(true);
    expect(document.activeElement).toBe(screen.getByText("menu last"));
    screen.getByText("behind").focus();
    tab();
    expect(document.activeElement).toBe(screen.getByText("menu first"));
  });

  it("lets only the top dialog act when one opens over another", () => {
    const under = vi.fn();
    const over = vi.fn();
    render(
      <App
        modals={[
          { name: "sheet", onClose: under },
          { name: "dialog", onClose: over },
        ]}
      />,
    );
    expect(document.activeElement).toBe(screen.getByText("dialog first"));
    screen.getByText("dialog last").focus();
    tab();
    expect(document.activeElement).toBe(screen.getByText("dialog first"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(over).toHaveBeenCalledTimes(1);
    expect(under).not.toHaveBeenCalled();
  });
});
