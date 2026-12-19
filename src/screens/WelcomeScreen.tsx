import { useCallback, useEffect, useState } from "react";
import { useApp } from "../app/AppContext";
import { ApiError } from "../core/api";
import { config } from "../core/config";
import { text } from "../core/text";
import { Button } from "../shell/Button";

interface Health {
  api_version: string;
  accepted_api_versions: string[];
}

type Status =
  | { kind: "checking" }
  | { kind: "connected"; version: string }
  | { kind: "version_unknown"; accepted: string[] }
  | { kind: "unreachable"; code: string }
  | { kind: "replay" };

/** The login gate's first form: it checks that the service answers. Login itself comes next. */
export function WelcomeScreen() {
  const { mode, api, actions } = useApp();
  const [status, setStatus] = useState<Status>(mode === "replay" ? { kind: "replay" } : { kind: "checking" });
  const service = config["system/service.json"];

  const check = useCallback(async (): Promise<Status> => {
    try {
      const health = await api.json<Health>("/health");
      return health.accepted_api_versions.includes(service.api_version)
        ? { kind: "connected", version: health.api_version }
        : { kind: "version_unknown", accepted: health.accepted_api_versions };
    } catch (error) {
      return { kind: "unreachable", code: error instanceof ApiError ? error.code : "unknown" };
    }
  }, [api, service.api_version]);

  useEffect(() => {
    if (mode === "replay") return;
    let cancelled = false;
    void check().then((next) => {
      if (!cancelled) setStatus(next);
    });
    return () => {
      cancelled = true;
    };
  }, [mode, check]);

  const retry = async () => {
    setStatus({ kind: "checking" });
    const next = await check();
    setStatus(next);
    if (next.kind === "unreachable") actions.reportError(next.code, text("errors.network"));
  };

  let message: string;
  switch (status.kind) {
    case "checking":
      message = text("welcome.checking");
      break;
    case "connected":
      message = text("welcome.connected", { version: status.version });
      break;
    case "version_unknown":
      message = text("welcome.version_unknown", { version: service.api_version, accepted: status.accepted.join(", ") });
      break;
    case "unreachable":
      message = text("welcome.unreachable", { url: service.base_url });
      break;
    case "replay":
      message = text("welcome.replay");
      break;
  }

  return (
    <div className="screen-body">
      <h2 className="screen-title">{text("welcome.title")}</h2>
      <div
        className={`card${status.kind === "unreachable" || status.kind === "version_unknown" ? " card--error" : ""}`}
      >
        <p className="card-text">{message}</p>
        {status.kind === "unreachable" && (
          <Button className="card-action" onClick={() => void retry()}>
            {text("welcome.retry")}
          </Button>
        )}
      </div>
      <p className="screen-note">{text("welcome.next")}</p>
    </div>
  );
}
