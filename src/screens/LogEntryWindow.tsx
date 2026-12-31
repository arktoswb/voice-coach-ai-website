import { useApp } from "../app/AppContext";
import { config } from "../core/config";
import { text } from "../core/text";
import { Button } from "../shell/Button";
import { ModalWindow } from "../shell/ModalWindow";

/** Writes a Session Log entry, or changes one. Closed without Cancel, it keeps the text for the next time. */
export function LogEntryWindow() {
  const { state, actions } = useApp();
  const { id, text: written, saving, error } = state.logEntry;
  return (
    <ModalWindow
      open={state.overlay === "log_entry"}
      title={text(id === null ? "session_log.new_title" : "session_log.edit_title")}
      onClose={actions.closeOverlay}
    >
      <textarea
        className="field log-entry-text"
        rows={10}
        data-focus-first
        aria-label={text("session_log.label")}
        placeholder={text("session_log.placeholder")}
        maxLength={config["content/session_log.json"].max_text_length}
        value={written}
        readOnly={saving}
        onChange={(event) => actions.editLogEntry(event.target.value)}
      />
      <div aria-live="polite">
        {error !== null && (
          <div className="card card--error log-entry-error">
            <p className="card-text">{error}</p>
          </div>
        )}
      </div>
      <div className="log-entry-actions">
        <Button variant="cancel" disabled={saving} onClick={actions.cancelLogEntry}>
          {text("common.cancel")}
        </Button>
        <Button disabled={saving || !written.trim()} onClick={actions.saveLogEntry}>
          {text("common.save")}
        </Button>
      </div>
    </ModalWindow>
  );
}
