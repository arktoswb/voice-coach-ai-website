// The real app, for the themes tool: AppView with working actions, so menus, windows and
// the theme picker open as they do live, but no service and no telemetry. The theme is
// the editor's; picking one in the app's theme picker picks it in the editor too.

import { useLayoutEffect, useMemo, useReducer, useRef, type ReactNode } from "react";
import { AppContext, type AppActions, type AppContextValue } from "../../src/app/AppContext";
import { AppView } from "../../src/app/AppView";
import { initialState, reduce } from "../../src/app/state";
import { ApiError, type Api } from "../../src/core/api";
import { config } from "../../src/core/config";
import { replayTelemetry } from "../../src/telemetry/telemetry";

/** Answers the health check as a service that accepts this website, and nothing else. */
const previewApi: Api = {
  json: async <T,>(path: string) => {
    const version = config["system/service.json"].api_version;
    if (path === "/health") return { api_version: version, accepted_api_versions: [version] } as T;
    throw new ApiError(0, "preview", `${path} is not answered in the themes tool`);
  },
  raw: async (path: string) => {
    throw new ApiError(0, "preview", `${path} is not answered in the themes tool`);
  },
};

export function usePreviewApp(themeId: string, onPickTheme: (id: string) => void) {
  const [state, dispatch] = useReducer(reduce, undefined, () => initialState(themeId));
  const pick = useRef(onPickTheme);
  useLayoutEffect(() => {
    pick.current = onPickTheme;
  });
  const toastId = useRef(0);

  const actions = useMemo<AppActions>(() => {
    const showToast = (message: string, kind: "error" | "notice" = "notice") =>
      dispatch({ type: "toast", toast: { id: ++toastId.current, message, kind } });
    return {
      navigate: (screen) => dispatch({ type: "navigate", screen }),
      back: () => dispatch({ type: "back" }),
      openOverlay: (overlay) => dispatch({ type: "overlay", overlay }),
      closeOverlay: () => dispatch({ type: "overlay", overlay: null }),
      setTheme: (id) => pick.current(id),
      showToast,
      dismissToast: () => dispatch({ type: "toast", toast: null }),
      reportError: (_code, message) => showToast(message, "error"),
    };
  }, []);

  const value: AppContextValue = {
    mode: "live",
    state: { ...state, themeId },
    actions,
    api: previewApi,
    telemetry: replayTelemetry,
  };
  return { value, actions };
}

/** The app, and over it what the page adds in the same context, such as a dialog. */
export function PreviewApp({ value, children }: { value: AppContextValue; children?: ReactNode }) {
  return (
    <AppContext.Provider value={value}>
      <AppView />
      {children}
    </AppContext.Provider>
  );
}
