import { useApp } from "../app/AppContext";
import { text } from "../core/text";
import { Dialog } from "../shell/Dialog";

/** Asks before an artifact or a Session Log entry is deleted: neither can be brought back. */
export function DeleteDialog() {
  const { state, actions } = useApp();
  const target = state.deleteTarget;
  if (!target) return null;
  return (
    <Dialog
      open={state.overlay === "delete"}
      title={text(target.kind === "artifacts" ? "delete_dialog.artifact_title" : "delete_dialog.session_log_title")}
      message={text("delete_dialog.message", { title: target.title })}
      actions={[
        { label: text("common.cancel"), variant: "cancel", onClick: actions.closeOverlay },
        { label: text("common.delete"), variant: "danger", onClick: actions.confirmDelete },
      ]}
      onClose={actions.closeOverlay}
    />
  );
}
