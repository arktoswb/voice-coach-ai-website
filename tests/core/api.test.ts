import { describe, expect, it, vi } from "vitest";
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
