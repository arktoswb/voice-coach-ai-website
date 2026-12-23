// The app as a user runs it: real service calls, telemetry sent, state changed by the
// user's actions (live.ts).

import { useEffect, useState, useSyncExternalStore } from "react";
import { AppContext } from "./AppContext";
import { AppView } from "./AppView";
import { createLive } from "./live";

export function LiveApp() {
  const [live] = useState(() => createLive());
  const state = useSyncExternalStore(live.subscribe, live.getState);
  useEffect(() => live.start(), [live]);

  const { mode, actions, data, api, telemetry } = live;
  return (
    <AppContext.Provider value={{ mode, state, actions, data, api, telemetry }}>
      <AppView />
    </AppContext.Provider>
  );
}
