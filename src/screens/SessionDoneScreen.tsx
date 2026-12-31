import { useApp } from "../app/AppContext";
import type { ScreenState } from "../app/state";
import { clock } from "../core/format";
import { text } from "../core/text";
import { Button } from "../shell/Button";
import { CheckGlyph } from "../shell/icons";
import { FlowSteps, Footer, Summary } from "./CoachParts";

/** The end of a coach session: what was done, and that it is in the Session Log. */
export function SessionDoneScreen({ screen }: { screen: ScreenState }) {
  const { actions } = useApp();
  const { logged } = screen;
  const steps = Number(screen.steps_done ?? 0);
  const items: [string, string][] = [
    [String(steps), text(steps === 1 ? "session_done.step" : "session_done.steps")],
    [clock(Number(screen.session_seconds ?? 0)), text("session_done.active_time")],
  ];
  return (
    <div className="screen-body coach-page">
      <FlowSteps at="log" />
      <div className="done">
        <span className="done-badge">
          <CheckGlyph />
        </span>
        <h2 className="done-title">{text("session_done.title")}</h2>
        {screen.artifact_title !== undefined && <p className="done-text">{screen.artifact_title}</p>}
        <p className="done-text" role="status">
          {text(
            logged === undefined ? "session_done.saving" : logged ? "session_done.logged" : "session_done.not_logged",
          )}
        </p>
        <Summary items={items} />
      </div>
      <Footer>
        <Button variant="cancel" onClick={() => actions.navigate({ screen: "session_log" })}>
          {text("session_done.to_log")}
        </Button>
        <Button onClick={() => actions.closeSession()}>{text("session_done.close")}</Button>
      </Footer>
    </div>
  );
}
