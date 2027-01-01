import { useApp } from "../app/AppContext";
import { text } from "../core/text";
import { Dialog } from "../shell/Dialog";

const TITLES = {
  artifacts: "delete_dialog.artifact_title",
  session_log: "delete_dialog.session_log_title",
  user: "delete_dialog.user_title",
} as const;

/** Asks before an artifact, a Session Log entry or the user is deleted: none can be brought back. */
export function DeleteDialog() {
  const { state, actions } = useApp();
  const target = state.deleteTarget;
  if (!target) return null;
  return (
    <Dialog
      open={state.overlay === "delete"}
      title={text(TITLES[target.kind])}
      message={
        target.kind === "user"
          ? text("delete_dialog.user_message", { name: target.title })
          : text("delete_dialog.message", { title: target.title })
      }
      actions={[
        { label: text("common.cancel"), variant: "cancel", onClick: actions.closeOverlay },
        { label: text("common.delete"), variant: "danger", onClick: actions.confirmDelete },
      ]}
      onClose={actions.closeOverlay}
    />
  );
}
