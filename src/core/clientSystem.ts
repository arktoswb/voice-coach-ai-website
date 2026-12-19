// client_system for every event and the X-Client-System header: the client and the
// system it runs on, read from the user agent, and the window's size when the event
// happens, so replay can show it at the size the user saw. Only the fields listed in
// configs/telemetry/client_system.json are kept.

import { config } from "./config";

export type ClientSystem = { client: string } & Record<string, string | number>;

export interface SystemSource {
  userAgent: string;
  maxTouchPoints: number;
  language: string;
  screenWidth: number;
  screenHeight: number;
  windowWidth: number;
  windowHeight: number;
}

// First match wins: Edge, Opera and Samsung Internet also say Chrome, and Chrome also
// says Safari. On iOS every browser is WebKit, but names itself with its own token.
const BROWSERS: [string, RegExp][] = [
  ["edge", /(?:Edg|EdgA|EdgiOS)\/([\d.]+)/],
  ["samsung_internet", /SamsungBrowser\/([\d.]+)/],
  ["opera", /(?:OPR|OPiOS)\/([\d.]+)/],
  ["firefox", /(?:Firefox|FxiOS)\/([\d.]+)/],
  ["chrome", /(?:Chrome|CriOS)\/([\d.]+)/],
  ["safari", /Version\/([\d.]+).*Safari\//],
];

export function detectClientSystem(source: SystemSource, collect: readonly string[], client: string): ClientSystem {
  const ua = source.userAgent;
  // iPadOS asks for desktop pages and says Macintosh; only touch gives it away.
  const iPadAsMac = /Macintosh/.test(ua) && source.maxTouchPoints > 1;

  let os = "other";
  let osVersion: string | undefined;
  let match: RegExpMatchArray | null;
  if (/iPhone|iPad|iPod/.test(ua) || iPadAsMac) {
    os = "ios";
    osVersion = ua.match(/OS (\d+[_\d]*) like Mac OS X/)?.[1]?.replace(/_/g, ".") ?? ua.match(/Version\/([\d.]+)/)?.[1];
  } else if ((match = ua.match(/Android ([\d.]+)/))) {
    os = "android";
    osVersion = match[1];
  } else if (/CrOS/.test(ua)) os = "chromeos";
  else if ((match = ua.match(/Windows NT ([\d.]+)/))) {
    os = "windows";
    osVersion = match[1];
  } else if ((match = ua.match(/Mac OS X (\d+[_\d]*)/))) {
    os = "macos";
    osVersion = match[1].replace(/_/g, ".");
  } else if (/Linux/.test(ua)) os = "linux";

  let deviceType = "desktop";
  if (/iPad/.test(ua) || iPadAsMac || (os === "android" && !/Mobile/.test(ua))) deviceType = "tablet";
  else if (/iPhone|iPod|Mobile/.test(ua)) deviceType = "phone";

  let browser = "other";
  let browserVersion: string | undefined;
  for (const [name, re] of BROWSERS) {
    const found = ua.match(re);
    if (found) {
      browser = name;
      browserVersion = found[1];
      break;
    }
  }

  const all: Record<string, string | number | undefined> = {
    device_type: deviceType,
    os,
    os_version: osVersion,
    browser,
    browser_version: browserVersion,
    language: source.language || undefined,
    screen_width: source.screenWidth || undefined,
    screen_height: source.screenHeight || undefined,
    window_width: source.windowWidth || undefined,
    window_height: source.windowHeight || undefined,
  };
  const out: ClientSystem = { client };
  for (const key of collect) {
    const value = all[key];
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** This browser's client_system now. Read on each event, since the window can be resized. */
export function clientSystem(): ClientSystem {
  const settings = config["telemetry/client_system.json"];
  return detectClientSystem(
    {
      userAgent: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints ?? 0,
      language: navigator.language,
      screenWidth: window.screen?.width ?? 0,
      screenHeight: window.screen?.height ?? 0,
      windowWidth: window.innerWidth,
      windowHeight: window.innerHeight,
    },
    settings.collect,
    settings.client,
  );
}
