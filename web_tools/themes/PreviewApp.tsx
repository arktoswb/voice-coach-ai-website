// The real app, for the themes tool: AppView with actions that move between screens, so
// menus, windows and the theme picker open as they do live, but no service and no
// telemetry. Screens show the sample data of configs/web_tools/themes.json, and what
// would change it does nothing. The theme is the editor's; picking one in the app's
// theme picker picks it in the editor too.

import { useLayoutEffect, useMemo, useReducer, useRef, type ReactNode } from "react";
import { AppContext, replayActions, type AppActions, type AppContextValue } from "../../src/app/AppContext";
import { AppView } from "../../src/app/AppView";
import { initialState, reduce, START_SCREEN } from "../../src/app/state";
import { replayApi } from "../../src/core/api";
import { config } from "../../src/core/config";
import { replayData } from "../../src/data/replay";
import { replayTelemetry } from "../../src/telemetry/telemetry";

const sample = config["web_tools/themes.json"];

export function usePreviewApp(themeId: string, onPickTheme: (id: string) => void) {
  const [state, dispatch] = useReducer(reduce, undefined, () => ({
    ...initialState(themeId),
    userId: sample.user_id,
    voiceId: sample.data.content?.voices?.default ?? null,
  }));
  const pick = useRef(onPickTheme);
  useLayoutEffect(() => {
    pick.current = onPickTheme;
  });
  const toastId = useRef(0);

  const actions = useMemo<AppActions>(() => {
    const showToast = (message: string, kind: "error" | "notice" = "notice") =>
      dispatch({ type: "toast", toast: { id: ++toastId.current, message, kind } });
    const toHome = async () => dispatch({ type: "navigate", screen: { screen: config["system/routes.json"].home } });
    return {
      ...replayActions,
      navigate: (screen) => dispatch({ type: "navigate", screen }),
      back: () => dispatch({ type: "back" }),
      openOverlay: (overlay) => dispatch({ type: "overlay", overlay }),
      closeOverlay: () => dispatch({ type: "overlay", overlay: null }),
      login: toHome,
      register: toHome,
      logout: () => dispatch({ type: "navigate", screen: START_SCREEN }),
      setTheme: (id) => pick.current(id),
      setVoice: (voiceId) => dispatch({ type: "voice", voiceId }),
      askDelete: (target) => dispatch({ type: "ask_delete", target }),
      confirmDelete: () => dispatch({ type: "overlay", overlay: null }),
      showToast,
      dismissToast: () => dispatch({ type: "toast", toast: null }),
      reportError: (_code, message) => showToast(message, "error"),
    };
  }, []);

  const data = useMemo(() => replayData(sample.data, state), [state]);
  const value: AppContextValue = {
    mode: "live",
    state: { ...state, themeId },
    actions,
    data,
    api: replayApi,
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
