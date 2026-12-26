import { useApp } from "../app/AppContext";
import { dateTime, duration, stepCount } from "../core/format";
import { text } from "../core/text";
import { useData } from "../data/data";
import { IconButton } from "../shell/Button";
import { DeleteIcon } from "../shell/icons";
import { DataStatus } from "./DataStatus";

/** The user's finished coach sessions, newest first, each to delete. */
export function SessionLogScreen() {
  const { actions } = useApp();
  const sessions = useData("session_log");
  return (
    <div className="screen-body">
      <h2 className="screen-title">{text("session_log.title")}</h2>
      <DataStatus data={sessions} />
      {sessions.status === "ready" && sessions.value.length === 0 && (
        <p className="card-text card-text--dim">{text("session_log.empty")}</p>
      )}
      {sessions.status === "ready" && sessions.value.length > 0 && (
        <ul className="rows">
          {sessions.value.map(({ id, artifact_title: title, started_at, duration_seconds, steps }) => {
            const time = dateTime(started_at);
            return (
              <li key={id} className="card row">
                <div className="row-text">
                  <span className="row-title">{title}</span>
                  <span className="row-detail">{time}</span>
                  <span className="row-detail">
                    {duration(duration_seconds)}, {stepCount(steps.length)}
                  </span>
                </div>
                <IconButton
                  label={text("session_log.delete", { title, time })}
                  onClick={() => actions.askDelete({ kind: "session_log", id: String(id), title: `${title}, ${time}` })}
                >
                  <DeleteIcon />
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
