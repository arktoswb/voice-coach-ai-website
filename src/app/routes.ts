// The screens by URL, as configs/system/routes.json maps them. A route holds what is
// open, not what the screen records about it: #/artifacts/7, not its step count.

import { config, feedbackEnabled } from "../core/config";
import { isFeedback, isFullScreen, type ScreenState } from "./state";

const routes = config["system/routes.json"];

export interface Place {
  screen: ScreenState;
  /** The screen under a full screen, else null. */
  previous: ScreenState | null;
}

/** The path of a screen, which says whether two are the same place; null for one with no route. */
export function pathOf(screen: ScreenState): string | null {
  if (!Object.hasOwn(routes.screens, screen.screen)) return null;
  return routes.screens[screen.screen].path.replace(/\{(\w+)\}/g, (_, field: string) =>
    encodeURIComponent(String(screen[field])),
  );
}

/** Whether two screens are the same place, whatever else they record. */
export function samePlace(a: ScreenState, b: ScreenState): boolean {
  return a.screen === b.screen && pathOf(a) === pathOf(b);
}

function routeOf(screen: ScreenState, over: ScreenState | null): string | null {
  const path = pathOf(screen);
  if (path === null) return null;
  const query = new URLSearchParams();
  for (const field of routes.screens[screen.screen].query) if (field in screen) query.set(field, String(screen[field]));
  const under = over && routeOf(over, null);
  if (under) query.set(routes.over_param, under);
  return query.size > 0 ? `${path}?${query}` : path;
}

/** The URL hash of a place, or null for a screen with no route, which leaves the URL as it is. */
export function hashOf(screen: ScreenState, previous: ScreenState | null): string | null {
  const route = routeOf(screen, isFullScreen(screen) ? previous : null);
  return route === null ? null : `#${route}`;
}

function matchPath(pattern: string, path: string): Record<string, string> | null {
  const want = pattern.split("/");
  const have = path.split("/");
  if (want.length !== have.length) return null;
  const fields: Record<string, string> = {};
  for (const [i, part] of want.entries()) {
    const field = part.match(/^\{(\w+)\}$/)?.[1];
    if (!field) {
      if (part !== have[i]) return null;
      continue;
    }
    try {
      fields[field] = decodeURIComponent(have[i]);
    } catch {
      return null; // a typed URL with a broken escape
    }
    if (!fields[field]) return null;
  }
  return fields;
}

/** The place a URL hash names, or null when it names none. */
export function placeOf(hash: string): Place | null {
  const [path, search = ""] = hash.replace(/^#/, "").split(/\?(.*)/s);
  const query = new URLSearchParams(search);
  for (const [name, route] of Object.entries(routes.screens)) {
    const fields = matchPath(route.path, path);
    if (!fields) continue;
    for (const field of route.query) if (query.get(field)) fields[field] = query.get(field)!;
    const screen: ScreenState = { ...fields, screen: name };
    if (!isFullScreen(screen)) return { screen, previous: null };
    const under = placeOf(query.get(routes.over_param) ?? "");
    return { screen, previous: under && !isFullScreen(under.screen) ? under.screen : null };
  }
  return null;
}

/**
 * The screen itself when the user may see it, else where they go instead: home, or the
 * login. One that a URL cannot open is kept only when it is open now, under open.
 */
function allowed(screen: ScreenState | null, loggedIn: boolean, open: ScreenState | null): ScreenState {
  const start = { screen: loggedIn ? routes.home : routes.login };
  if (!screen || (isFeedback(screen.screen) && !feedbackEnabled())) return start;
  const fits = loggedIn ? screen.screen !== routes.login : !routes.screens[screen.screen].requires_login;
  if (!fits) return start;
  const { opens_as } = routes.screens[screen.screen];
  return opens_as && !(open && samePlace(screen, open)) ? { ...screen, screen: opens_as } : screen;
}

/** Where a URL leads this user, and whether that is the place it names. open is the screen that is open now. */
export function openAt(
  hash: string,
  loggedIn: boolean,
  open: ScreenState | null = null,
): Place & { restored: boolean } {
  const place = placeOf(hash);
  const screen = allowed(place?.screen ?? null, loggedIn, open);
  return {
    screen,
    previous: isFullScreen(screen) ? allowed(place?.previous ?? null, loggedIn, open) : null,
    restored: place !== null && screen === place.screen,
  };
}
