import { afterEach, describe, expect, it, vi } from "vitest";
import { telemetrySessionId } from "../../src/core/session";

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("telemetry session id", () => {
  it("keeps one id across reads in the same tab", () => {
    expect(telemetrySessionId()).toBe(telemetrySessionId());
  });

  it("makes an id when the browser denies storage itself", () => {
    // Blocking site data makes reading window.sessionStorage throw, before any getItem.
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    });
    expect(telemetrySessionId()).toMatch(/^s_/);
  });
});
