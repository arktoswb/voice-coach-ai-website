import { useEffect } from "react";
import { useApp } from "../app/AppContext";
import { config } from "../core/config";

/**
 * The toast: fixed dark in every theme, a status line over whatever screen it is on.
 * An error sits at the bottom with a red edge; a notice at the top with the accent.
 */
export function Toast() {
  const { state, actions, mode } = useApp();
  const toast = state.toast;
  useEffect(() => {
    if (!toast || mode === "replay") return;
    const shell = config["system/shell.json"];
    const timer = setTimeout(actions.dismissToast, toast.kind === "error" ? shell.error_toast_ms : shell.toast_ms);
    return () => clearTimeout(timer);
  }, [toast, mode, actions]);
  if (!toast) return null;
  return (
    <div className={`toast toast--${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}>
      <div key={toast.id} className="toast-label" onClick={actions.dismissToast}>
        {toast.message}
      </div>
    </div>
  );
}
