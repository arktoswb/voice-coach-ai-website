import type { Loaded } from "../data/data";
import { text } from "../core/text";
import { Button } from "../shell/Button";

/** What a screen shows in place of data it does not have: that it loads, why it failed, or that a replay lacks it. */
export function DataStatus({ data }: { data: Loaded<unknown> & { reload: () => void } }) {
  switch (data.status) {
    case "loading":
      return <p className="card-text card-text--dim">{text("common.loading")}</p>;
    case "missing":
      return <p className="card-text card-text--dim">{text("replay.data_not_passed")}</p>;
    case "failed":
      return (
        <div className="card card--error">
          <p className="card-text">{data.message}</p>
          <Button className="card-action" onClick={data.reload}>
            {text("common.retry")}
          </Button>
        </div>
      );
    case "ready":
      return null;
  }
}
