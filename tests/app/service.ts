// A small stand-in for the service, for tests of the live app: it keeps users, artifacts
// and log entries in memory and answers as API_USER.md says.
import { vi } from "vitest";
import { config } from "../../src/core/config";
import type { Artifact, ArtifactTask, LogEntry, UserSettings } from "../../src/data/shapes";
import type { ClientEvent } from "../../src/telemetry/check";
import { allThemes } from "../../src/theme/themes";

const base = config["system/service.json"].base_url;

export const voices = [
  { id: "v1", name: "Voice one" },
  { id: "v2", name: "Voice two" },
];
export const examples = [
  { id: "ex_1", title: "Example one", prompt: "The first example prompt" },
  { id: "ex_2", title: "Example two", prompt: "The second example prompt" },
];

export const artifact = (id: number, title: string): Artifact => ({
  id,
  updated_at: "2026-12-08T09:15:02.481000Z",
  document: {
    title,
    description: `About ${title}`,
    steps: [
      { text: `${title} step`, seconds: 90 },
      { text: `${title} question`, answer: `${title} answer` },
    ],
    playlist: { shuffle: false, random: false, repeat: true },
    ai_can_read: true,
  },
});

export const logEntry = (id: number, text: string): LogEntry => ({
  id,
  text,
  created_at: "2026-12-09T06:00:00Z",
  updated_at: "2026-12-09T06:00:00Z",
});

export interface Call {
  method: string;
  path: string;
  body: unknown;
  token: string | null;
}

export type Answer = { status: number; body: unknown } | "unreachable";

export function fakeService() {
  const settings = (): UserSettings => ({ theme: allThemes[0].id, voice_id: voices[0].id });
  const service = {
    users: [
      { id: 1, name: "Anna", settings: settings() },
      { id: 2, name: "Ben", settings: { ...settings(), theme: allThemes[1].id } },
    ],
    artifacts: { "1": [artifact(7, "Yoga"), artifact(5, "Twister")], "2": [] } as Record<string, Artifact[]>,
    entries: { "1": [logEntry(4, "Yoga"), logEntry(3, "Twister")] } as Record<string, LogEntry[]>,
    task: null as ArtifactTask | null,
    calls: [] as Call[],
    events: [] as ClientEvent[],
    /** Answers a call in place of the service, when it returns something. */
    override: (() => undefined) as (call: Call) => Answer | Promise<Answer> | undefined,
    called: (method: string, path: string) => service.calls.filter((c) => c.method === method && c.path === path),
    names: () => service.events.map((e) => e.event),
  };
  const error = (status: number, code: string) => ({
    status,
    body: { error: { code, message: `message of ${code}` } },
  });
  const ok = (body: unknown, status = 200) => ({ status, body });

  function answer({ method, path, body, token }: Call): Answer {
    const user = service.users.find((u) => String(u.id) === token);
    const mine = (lists: Record<string, { id: string | number }[]>) => (lists[token!] ??= []);
    const loggedIn = (u: (typeof service.users)[number]) => ({ token: String(u.id), user: u });
    if (path === "/telemetry/events") {
      service.events.push(...(body as { events: ClientEvent[] }).events);
      return ok({ accepted: [], rejected: [] });
    }
    if (path === "/users" && method === "GET") return ok({ users: service.users });
    if (path === "/users") {
      const { name } = body as { name: string };
      if (service.users.some((u) => u.name === name)) return error(409, "user_name_taken");
      const added = { id: service.users.length + 1, name, settings: settings() };
      service.users.push(added);
      return ok(loggedIn(added), 201);
    }
    if (path === "/auth/login")
      return ok(loggedIn(service.users.find((u) => u.id === (body as { user_id: number }).user_id)!));
    if (path === "/content/example-prompts") return ok({ prompts: examples });
    if (path === "/content/voices") return ok({ default: voices[0].id, voices });
    if (path === "/contact-messages") return ok({ id: 1 }, 201);
    if (!user) return error(401, "not_logged_in");
    if (path === "/auth/logout") return ok(null, 204);
    if (path === "/users/me/settings") {
      Object.assign(user.settings, body);
      return ok({ ...user.settings });
    }
    if (path === "/users/me" && method === "DELETE") {
      service.users = service.users.filter((u) => u !== user);
      return ok(null, 204);
    }
    if (path === "/feature-requests") return ok({ id: 1 }, 201);
    if (path === "/artifacts" && method === "POST") {
      const { title, steps } = body as Artifact["document"];
      const made = artifact(30, title);
      made.document = { ...made.document, description: "", steps };
      service.artifacts[token!] = [made, ...(mine(service.artifacts) as Artifact[])];
      return ok({ artifact: made, repairs: [] }, 201);
    }
    if (path === "/artifacts") return ok({ artifacts: mine(service.artifacts) });
    if (path === "/session-log" && method === "POST") {
      const saved = logEntry(100 + mine(service.entries).length, (body as { text: string }).text.trim());
      service.entries[token!] = [saved, ...service.entries[token!]];
      return ok(saved, 201);
    }
    if (path === "/session-log") return ok({ entries: mine(service.entries) });
    if (path === "/speech") return ok("sound");
    if (path.startsWith("/artifact-tasks/"))
      return service.task ? ok(service.task) : error(404, "artifact_task_not_found");
    const [, kind, id, part] = path.split("/");
    if (kind === "artifacts" && (method === "GET" || method === "PUT")) {
      const now = (mine(service.artifacts) as Artifact[]).find((row) => String(row.id) === id);
      if (!now) return error(404, "artifact_not_found");
      if (method === "GET") return ok(now);
      if (part === "ai-access") {
        const changed = { ...now, document: { ...now.document, ...(body as { ai_can_read: boolean }) } };
        service.artifacts[token!] = service.artifacts[token!].map((row) => (row === now ? changed : row));
        return ok(changed);
      }
      // As the service does: these two are not a client's to send.
      if ("ai_can_read" in (body as object) || "schema_version" in (body as object)) return error(422, "unknown_field");
      const saved = { ...now, document: { ...now.document, ...(body as object) } };
      service.artifacts[token!] = service.artifacts[token!].map((row) => (row === now ? saved : row));
      return ok({ artifact: saved, repairs: [] });
    }
    if (method === "PUT" && kind === "session-log") {
      const entry = (mine(service.entries) as LogEntry[]).find((row) => String(row.id) === id);
      if (!entry) return error(404, "session_log_not_found");
      const saved = { ...entry, text: (body as { text: string }).text.trim() };
      service.entries[token!] = service.entries[token!].map((row) => (row === entry ? saved : row));
      return ok(saved);
    }
    if (method === "DELETE") {
      const lists: Record<string, { id: string | number }[]> =
        kind === "artifacts" ? service.artifacts : service.entries;
      if (!mine(lists).some((row) => String(row.id) === id)) return error(404, "not_found");
      lists[token!] = mine(lists).filter((row) => String(row.id) !== id);
      return ok(null, 204);
    }
    throw new Error(`the fake service has no ${method} ${path}`);
  }

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      // As the browser does: a call aborted before it starts is never sent.
      init.signal?.throwIfAborted();
      const token = (init.headers as Record<string, string>).Authorization?.replace("Bearer ", "") ?? null;
      const call: Call = {
        method: init.method ?? "GET",
        path: url.replace(base, ""),
        body: init.body ? JSON.parse(init.body as string) : undefined,
        token,
      };
      service.calls.push(call);
      const given = (await service.override(call)) ?? answer(call);
      if (given === "unreachable") throw new TypeError("Failed to fetch");
      return new Response(given.status === 204 ? null : JSON.stringify(given.body), { status: given.status });
    }),
  );
  return service;
}
