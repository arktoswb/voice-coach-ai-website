import type { RefObject } from "react";
import { isBusy, type AiRequest } from "../app/state";
import { config } from "../core/config";
import { text } from "../core/text";
import { Button } from "../shell/Button";
import { useSuggestion } from "./useSuggestion";

const NONE: string[] = [];

/**
 * The box where the user asks AI for something in their own words, and what became of the
 * request: it waits while AI works, and one that failed can be changed and sent again.
 * words is where its texts are, and suggestions take turns as its placeholder.
 */
export function AiRequestBox(props: {
  id: string;
  words: "create" | "remake";
  rows: number;
  request: AiRequest;
  suggestions?: string[];
  boxRef?: RefObject<HTMLTextAreaElement | null>;
  onEdit: (prompt: string) => void;
  onSubmit: () => void;
}) {
  const { id, words, rows, request, suggestions = NONE, boxRef, onEdit, onSubmit } = props;
  const { prompt, status, error } = request;
  const busy = isBusy(request);
  const suggestion = useSuggestion(suggestions, prompt === "" && !busy);
  return (
    <div className="ai-request">
      <label className="login-label" htmlFor={id}>
        {text(`${words}.label`)}
      </label>
      <textarea
        id={id}
        ref={boxRef}
        className="field ai-request-prompt"
        rows={rows}
        maxLength={config["content/ai_requests.json"].max_prompt_length}
        value={prompt}
        placeholder={suggestion ?? text(`${words}.placeholder`)}
        readOnly={busy}
        onChange={(event) => onEdit(event.target.value)}
      />
      <Button className="ai-request-submit" disabled={busy || !prompt.trim()} onClick={onSubmit}>
        {text(`${words}.submit`)}
      </Button>
      <div aria-live="polite">
        {busy && (
          <div className="ai-request-status">
            <p className="waiting">
              {text("ai_request.waiting")}
              <span className="waiting-dots" aria-hidden="true">
                <span>.</span>
                <span>.</span>
                <span>.</span>
              </span>
            </p>
            <p className="card-text">{text(`${words}.waiting`)}</p>
          </div>
        )}
        {status === "gave_up" && <p className="card-text ai-request-status">{text(`${words}.gave_up`)}</p>}
        {status === "failed" && (
          <div className="card card--error ai-request-status">
            <p className="card-text">{error}</p>
          </div>
        )}
      </div>
    </div>
  );
}
