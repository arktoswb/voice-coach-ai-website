import { useApp } from "../app/AppContext";
import { dateTime } from "../core/format";
import { text } from "../core/text";
import { useData } from "../data/data";
import { Button, IconButton } from "../shell/Button";
import { DeleteIcon, EditIcon } from "../shell/icons";
import { DataStatus } from "./DataStatus";

/** The user's Session Log, newest first: entries of any text, written by the coach or by hand. */
export function SessionLogScreen() {
  const { actions } = useApp();
  const entries = useData("session_log");
  return (
    <div className="screen-body list-page">
      <div className="list-head">
        <h2 className="screen-title">{text("session_log.title")}</h2>
        <Button onClick={() => actions.openLogEntry(null)}>{text("session_log.add")}</Button>
      </div>
      <DataStatus data={entries} />
      {entries.status === "ready" && entries.value.length === 0 && (
        <p className="card-text card-text--dim">{text("session_log.empty")}</p>
      )}
      {entries.status === "ready" && entries.value.length > 0 && (
        <ul className="rows">
          {entries.value.map((entry) => {
            const time = dateTime(entry.created_at);
            // An entry has no title: its first line names it.
            const title = entry.text.split("\n", 1)[0];
            return (
              <li key={entry.id} className="card row">
                <div className="row-text">
                  <span className="row-detail">{time}</span>
                  <span className="log-text">{entry.text}</span>
                </div>
                <IconButton
                  label={text("session_log.edit", { title, time })}
                  onClick={() => actions.openLogEntry(entry)}
                >
                  <EditIcon />
                </IconButton>
                <IconButton
                  label={text("session_log.delete", { title, time })}
                  onClick={() =>
                    actions.askDelete({ kind: "session_log", id: String(entry.id), title: `${title}, ${time}` })
                  }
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
