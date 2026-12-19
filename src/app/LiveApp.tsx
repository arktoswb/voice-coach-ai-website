// The app as a user runs it: real service calls, telemetry sent, state changed by the
// user's actions.

import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { createApi } from "../core/api";
import { telemetrySessionId } from "../core/session";
import { createTelemetry } from "../telemetry/telemetry";
import { storedThemeId, storeThemeId } from "../theme/themes";
import { AppContext, type AppActions, type AppContextValue } from "./AppContext";
import { AppView } from "./AppView";
import { initialState, reduce, START_SCREEN, type AppState } from "./state";

function sameScreen(a: AppState["screen"], b: AppState["screen"]): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => a[key] === b[key]);
}

export function LiveApp() {
  const [services] = useState(() => {
    const sessionId = telemetrySessionId();
    // The login token arrives with login; until then calls go without one.
    const api = createApi({ sessionId, token: () => null });
    return { api, telemetry: createTelemetry({ api, sessionId }) };
  });
  const [state, dispatch] = useReducer(reduce, undefined, () => initialState(storedThemeId()));
  // Actions read the state they act on from here, so they stay one stable object.
  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  }, [state]);
  const toastId = useRef(0);
  const opened = useRef(false);

  const actions = useMemo<AppActions>(() => {
    const { telemetry } = services;
    const showToast = (message: string, kind: "error" | "notice" = "notice") =>
      dispatch({ type: "toast", toast: { id: ++toastId.current, message, kind } });
    const go = (type: "navigate" | "back", screen: AppState["screen"]) => {
      const before = stateRef.current.screen;
      if (sameScreen(before, screen)) return;
      dispatch(type === "navigate" ? { type, screen } : { type });
      telemetry.track("screen_viewed", { stateBefore: before, stateAfter: screen });
    };
    return {
      navigate: (screen) => go("navigate", screen),
      back: () => go("back", stateRef.current.previousScreen ?? START_SCREEN),
      openOverlay: (overlay) => dispatch({ type: "overlay", overlay }),
      closeOverlay: () => dispatch({ type: "overlay", overlay: null }),
      setTheme: (themeId) => {
        dispatch({ type: "theme", themeId });
        storeThemeId(themeId);
      },
      showToast,
      dismissToast: () => dispatch({ type: "toast", toast: null }),
      reportError: (code, message) => {
        showToast(message, "error");
        telemetry.track("client_error", {
          stateBefore: stateRef.current.screen,
          data: { error_code: code, error_message: message },
        });
      },
    };
  }, [services]);

  useEffect(() => services.telemetry.start(), [services]);

  useEffect(() => {
    // Once per page load, also under StrictMode's second effect run.
    if (opened.current) return;
    opened.current = true;
    services.telemetry.track("app_opened", { stateAfter: stateRef.current.screen, data: { restored: false } });
  }, [services]);

  const value: AppContextValue = { mode: "live", state, actions, ...services };
  return (
    <AppContext.Provider value={value}>
      <AppView />
    </AppContext.Provider>
  );
}
