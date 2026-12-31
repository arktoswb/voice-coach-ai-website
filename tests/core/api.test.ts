import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, createApi } from "../../src/core/api";
import { clientVersion, config } from "../../src/core/config";

const service = config["system/service.json"];
const names = service.headers;
const SYSTEM = { client: "website", browser: "chrome" };

function fakeFetch(response: Response | Error) {
  return vi.fn<typeof fetch>(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/**
 * A fetch whose headers arrive at once and whose body never ends, as from a service
 * that stalls mid-answer. Like the browser's, the body fails when the call is aborted.
 */
function stalledFetch(status = 200) {
  return vi.fn<typeof fetch>(async (_url, init) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"partial":'));
        init?.signal?.addEventListener("abort", () =>
          controller.error(new DOMException("The operation was aborted.", "AbortError")),
        );
      },
    });
    return new Response(body, { status, headers: { "Content-Type": "application/json" } });
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("api client deadline", () => {
  const timeoutMs = service.request_timeout_seconds * 1000;
  const api = (fetch: typeof globalThis.fetch) =>
    createApi({ sessionId: "s_1", token: () => null, clientSystem: () => SYSTEM, fetch });

  it("covers reading a JSON body: a stalled one is a timeout", async () => {
    vi.useFakeTimers();
    const answer = api(stalledFetch()).json("/health");
    const caught = answer.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(timeoutMs);
    expect(await caught).toMatchObject({ status: 0, code: "timeout" });
  });

  it("covers reading an error body", async () => {
    vi.useFakeTimers();
    const caught = api(stalledFetch(500))
      .json("/health")
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(timeoutMs);
    expect(await caught).toMatchObject({ status: 0, code: "timeout" });
  });

  it("is cut short by the caller's signal, also while the body is read", async () => {
    const cancel = new AbortController();
    const { signal } = cancel;
    const response = await api(stalledFetch()).raw("/speech", { signal });
    const audio = response.arrayBuffer().catch((e: unknown) => e);
    const users = api(stalledFetch())
      .json("/users", { signal })
      .catch((e: unknown) => e);
    await new Promise((resolve) => setTimeout(resolve, 0));
    cancel.abort();
    expect(await audio).toMatchObject({ name: "AbortError" });
    expect(await users).toMatchObject({ status: 0, code: "cancelled" });
  });

  it("ends when raw answers, so a body such as audio streams for as long as it takes", async () => {
    vi.useFakeTimers();
    const response = await api(stalledFetch()).raw("/speech");
    await vi.advanceTimersByTimeAsync(timeoutMs * 2);
    const reader = response.body!.getReader();
    expect((await reader.read()).done).toBe(false);
    reader.releaseLock();
  });
});

describe("api client", () => {
  it("sends the version and telemetry headers on every call", async () => {
    const fetch = fakeFetch(json({ ok: true }));
    const api = createApi({ sessionId: "s_1", token: () => "7", clientSystem: () => SYSTEM, fetch });
    await api.json("/users", { method: "POST", body: { name: "Anna" } });

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(`${service.base_url}/users`);
    const headers = init!.headers as Record<string, string>;
    expect(headers[names.api_version]).toBe(service.api_version);
    expect(headers[names.client_version]).toBe(clientVersion);
    expect(JSON.parse(headers[names.client_system])).toEqual(SYSTEM);
    expect(headers[names.session_id]).toBe("s_1");
    expect(headers[names.client_time]).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}[+-]\d\d:\d\d$/);
    expect(headers.Authorization).toBe("Bearer 7");
    expect(init!.body).toBe(JSON.stringify({ name: "Anna" }));
  });

  it("sends no Authorization before login", async () => {
    const fetch = fakeFetch(json({}));
    await createApi({ sessionId: "s_1", token: () => null, clientSystem: () => SYSTEM, fetch }).json("/health");
    expect((fetch.mock.calls[0][1]!.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it("turns the service's error shape into ApiError", async () => {
    const fetch = fakeFetch(json({ error: { code: "user_name_taken", message: "Taken." } }, 409));
    const api = createApi({ sessionId: "s_1", token: () => null, clientSystem: () => SYSTEM, fetch });
    await expect(api.json("/users")).rejects.toMatchObject({ status: 409, code: "user_name_taken", message: "Taken." });
  });

  it("answers a network failure as ApiError with status 0", async () => {
    const api = createApi({
      sessionId: "s_1",
      token: () => null,
      clientSystem: () => SYSTEM,
      fetch: fakeFetch(new TypeError("Failed to fetch")),
    });
    const error = await api.json("/health").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: "network" });
  });

  it("answers null for an empty body", async () => {
    const api = createApi({
      sessionId: "s_1",
      token: () => null,
      clientSystem: () => SYSTEM,
      fetch: fakeFetch(new Response(null, { status: 204 })),
    });
    await expect(api.json("/auth/logout", { method: "POST" })).resolves.toBeNull();
  });
});
