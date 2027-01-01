import { useApp } from "../app/AppContext";
import type { FeedbackKind } from "../app/state";
import { config } from "../core/config";
import { text } from "../core/text";
import { Button } from "../shell/Button";
import { ModalWindow } from "../shell/ModalWindow";

const limits = config["content/feedback.json"];

/** The form of a feature request, or of a contact message, which also asks who writes. Closed before it is sent, it keeps its text. */
export function FeedbackWindow({ kind }: { kind: FeedbackKind }) {
  const { state, actions } = useApp();
  const { message, name, email, status, error } = state.feedback[kind];
  const sending = status === "sending";
  return (
    <ModalWindow open={state.screen.screen === kind} title={text(`${kind}.title`)} onClose={actions.back}>
      {status === "sent" ? (
        <div role="status">
          <p className="card-text">{text(`${kind}.sent`)}</p>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            actions.submitFeedback(kind);
          }}
        >
          <p className="card-text">{text(`${kind}.intro`)}</p>
          {kind === "contact_message" && (
            <>
              <label className="login-label feedback-label" htmlFor={`${kind}-name`}>
                {text("contact_message.name")}
              </label>
              <input
                id={`${kind}-name`}
                className="field"
                autoComplete="name"
                maxLength={limits.max_name_length}
                value={name}
                readOnly={sending}
                onChange={(event) => actions.editFeedback(kind, { name: event.target.value })}
              />
              <label className="login-label feedback-label" htmlFor={`${kind}-email`}>
                {text("contact_message.email")}
              </label>
              <input
                id={`${kind}-email`}
                className="field"
                type="email"
                autoComplete="email"
                maxLength={limits.max_email_length}
                value={email}
                readOnly={sending}
                onChange={(event) => actions.editFeedback(kind, { email: event.target.value })}
              />
            </>
          )}
          <label className="login-label feedback-label" htmlFor={`${kind}-message`}>
            {text(`${kind}.message`)}
          </label>
          <textarea
            id={`${kind}-message`}
            className="field log-entry-text"
            rows={6}
            data-focus-first
            placeholder={text(`${kind}.placeholder`)}
            maxLength={limits.max_message_length}
            value={message}
            readOnly={sending}
            onChange={(event) => actions.editFeedback(kind, { message: event.target.value })}
          />
          <div aria-live="polite">
            {error !== null && (
              <div className="card card--error log-entry-error">
                <p className="card-text">{error}</p>
              </div>
            )}
          </div>
          <div className="log-entry-actions">
            <Button variant="cancel" onClick={actions.back}>
              {text("common.cancel")}
            </Button>
            <Button type="submit" disabled={sending || !message.trim()}>
              {text(`${kind}.submit`)}
            </Button>
          </div>
        </form>
      )}
      {status === "sent" && (
        <div className="log-entry-actions">
          <Button onClick={actions.back}>{text("common.close")}</Button>
        </div>
      )}
    </ModalWindow>
  );
}
