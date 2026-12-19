import { describe, expect, it } from "vitest";
import { detectClientSystem } from "../../src/core/clientSystem";

const ALL = [
  "device_type",
  "os",
  "os_version",
  "browser",
  "browser_version",
  "language",
  "screen_width",
  "screen_height",
  "window_width",
  "window_height",
];
const detect = (userAgent: string, maxTouchPoints = 0) =>
  detectClientSystem(
    {
      userAgent,
      maxTouchPoints,
      language: "en-US",
      screenWidth: 390,
      screenHeight: 844,
      windowWidth: 390,
      windowHeight: 700,
    },
    ALL,
    "website",
  );

describe("client system", () => {
  it("reads iPhone Safari", () => {
    const system = detect(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
      5,
    );
    expect(system).toMatchObject({
      client: "website",
      device_type: "phone",
      os: "ios",
      os_version: "18.2",
      browser: "safari",
      browser_version: "18.2",
    });
  });

  it("reads Chrome on iPhone as chrome", () => {
    const system = detect(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
      5,
    );
    expect(system).toMatchObject({ os: "ios", browser: "chrome" });
  });

  it("reads an iPad that asks for desktop pages as an iOS tablet", () => {
    const system = detect(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
      5,
    );
    expect(system).toMatchObject({ device_type: "tablet", os: "ios", browser: "safari" });
  });

  it("reads desktop Chrome on macOS", () => {
    const system = detect(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    );
    expect(system).toMatchObject({
      device_type: "desktop",
      os: "macos",
      browser: "chrome",
      browser_version: "131.0.0.0",
    });
  });

  it("reads Edge on Windows and Samsung Internet on Android", () => {
    expect(
      detect(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.70",
      ),
    ).toMatchObject({ os: "windows", browser: "edge" });
    expect(
      detect(
        "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
      ),
    ).toMatchObject({ device_type: "phone", os: "android", os_version: "14", browser: "samsung_internet" });
  });

  it("keeps only the fields it is told to collect", () => {
    const system = detectClientSystem(
      {
        userAgent: "Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0",
        maxTouchPoints: 0,
        language: "en",
        screenWidth: 1,
        screenHeight: 1,
        windowWidth: 1,
        windowHeight: 1,
      },
      ["browser"],
      "website",
    );
    expect(system).toEqual({ client: "website", browser: "firefox" });
  });
});
