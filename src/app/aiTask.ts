// Waiting for a task that creates or remakes an artifact. It runs in the service, which
// says in each answer how often to ask and when to stop waiting.

import { ApiError, type Api } from "../core/api";
import type { ArtifactTask } from "../data/shapes";

const sleep = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

export const taskPath = (taskId: string) => `/artifact-tasks/${encodeURIComponent(taskId)}`;

/**
 * Asks for the task until it ended. Answers "gave_up" when that takes too long: the task
 * goes on without the website. Answers null once awaited says that nothing waits for the task answered.
 */
export async function untilDone(
  api: Api,
  first: ArtifactTask,
  awaited: (taskId: string) => boolean,
): Promise<ArtifactTask | "gave_up" | null> {
  let task = first;
  const started = Date.now();
  while (task.status === "pending" && task.client_polling) {
    const { interval_seconds, give_up_after_seconds } = task.client_polling;
    await sleep(interval_seconds);
    if (!awaited(task.task_id)) return null;
    if (Date.now() - started > give_up_after_seconds * 1000) return "gave_up";
    try {
      task = await api.json<ArtifactTask>(taskPath(task.task_id));
    } catch (error) {
      // The service out of reach for a moment says nothing of the task: ask again.
      if (error instanceof ApiError && error.status === 0) continue;
      throw error;
    }
    if (!awaited(task.task_id)) return null;
  }
  return task;
}
