import type { ScreenState } from "../app/state";
import { text } from "../core/text";

/**
 * A screen this website version does not draw yet, as in a replay recorded by a newer
 * version: its name and the state fields telemetry recorded for it. It draws the screen
 * it is given, which is the one under a full screen such as settings. A screen whose data
 * a replay was not given shows the same way, with message saying so.
 */
export function PlaceholderScreen({ screen: shown, message }: { screen: ScreenState; message?: string }) {
  const { screen, ...fields } = shown;
  const entries = Object.entries(fields);
  return (
    <div className="screen-body">
      <h2 className="screen-title">{text("placeholder.title", { screen })}</h2>
      <div className="card">
        <p className="card-text">{message ?? text("placeholder.not_built")}</p>
        {entries.length === 0 ? (
          <p className="card-text card-text--dim">{text("placeholder.no_fields")}</p>
        ) : (
          <dl className="fields">
            {entries.map(([key, value]) => (
              <div key={key} className="fields-row">
                <dt>{key}</dt>
                <dd>{String(value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
}
