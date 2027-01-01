// How the analytics dashboard passes a session to the replay tool without the page calling it:
// window messages. The page tells its opener or parent it is ready; the dashboard posts
// the input; the page answers with the data those records need. A dashboard that does
// not know what to send posts the records alone first, then again with the data. The
// contract with the dashboard is integration_docs/REPLAY.md.

import { useEffect, useRef } from "react";
import { config } from "../../src/core/config";
import { dataNeeded, parseReplayInput, type ReplayInput } from "../../src/replay/input";

const replay = config["web_tools/replay.json"];

/** The window that opened or embeds this page, if any. */
function host(): Window | null {
  if (window.opener) return window.opener as Window;
  return window.parent !== window ? window.parent : null;
}

export function useReplayMessages(onLoad: (input: ReplayInput) => void, onError: (reason: string) => void) {
  const handlers = useRef({ onLoad, onError });
  const announced = useRef(false);
  useEffect(() => {
    handlers.current = { onLoad, onError };
  });

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!replay.message_origins.includes(event.origin)) return;
      const message = event.data as { type?: unknown; input?: unknown } | null;
      if (message?.type !== replay.messages.load) return;
      try {
        const input = parseReplayInput(message.input);
        (event.source as Window | null)?.postMessage(
          { type: replay.messages.needs, needs: dataNeeded(input.records) },
          event.origin,
        );
        handlers.current.onLoad(input);
      } catch (e) {
        handlers.current.onError(e instanceof Error ? e.message : String(e));
      }
    };
    window.addEventListener("message", onMessage);
    // Only the allowed origins can receive it; the browser drops it for any other.
    const target = host();
    // Once per page load, also under StrictMode's second effect run.
    if (target && !announced.current)
      for (const origin of replay.message_origins) target.postMessage({ type: replay.messages.ready }, origin);
    announced.current = true;
    return () => window.removeEventListener("message", onMessage);
  }, []);
}
