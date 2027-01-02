// The data layer: how a screen gets the data it shows, the same in both modes. Live
// (live.ts) reads the service and keeps what it read; replay (replay.ts) reads what was
// passed in with the session. A screen never knows which side answered.

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useApp } from "../app/AppContext";
import type { DataKind, DataKinds, StepMedia } from "./shapes";

export type Loaded<T> =
  | { status: "loading" }
  | { status: "ready"; value: T }
  /** Live only: the service did not give it. message is for the user. */
  | { status: "failed"; message: string }
  /** Replay only: it was not passed in. */
  | { status: "missing" };

/** Where an img or video element gets a step's image from. */
export interface MediaSource {
  url: string;
  /** A video's first frame, where there is one. */
  still: string | null;
}

export interface DataLayer {
  /** What is known now. The same object until it changes. */
  get<K extends DataKind>(kind: K): Loaded<DataKinds[K]>;
  /** Reads it again; what is known shows meanwhile. Never rejects. */
  load(kind: DataKind): Promise<void>;
  subscribe(onChange: () => void): () => void;
  /** Null when it was not passed in with a replay. */
  media(media: StepMedia): MediaSource | null;
}

/** A screen's data: read when the screen opens, and redrawn when it changes. */
export function useData<K extends DataKind>(kind: K): Loaded<DataKinds[K]> & { reload: () => void } {
  const { data } = useApp();
  const loaded = useSyncExternalStore(data.subscribe, () => data.get(kind));
  useEffect(() => void data.load(kind), [data, kind]);
  const reload = useCallback(() => void data.load(kind), [data, kind]);
  return { ...loaded, reload };
}
