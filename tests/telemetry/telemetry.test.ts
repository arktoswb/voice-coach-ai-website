import { describe, expect, it, vi } from "vitest";
import { ApiError, type Api } from "../../src/core/api";
import { config } from "../../src/core/config";
import { createTelemetry } from "../../src/telemetry/telemetry";

const sending = config["telemetry/sending.json"];
const SYSTEM = { client: "website" };

function setup(answer: (events: { event_id: string }[]) => Promise<unknown>) {
  const sent: { event_id: string; event: string }[][] = [];
  const requests: { events: unknown[]; keepalive: boolean; bytes: number }[] = [];
  const api: Api = {
    json: vi.fn(async (_path, request) => {
      const events = (request!.body as { events: { event_id: string; event: string }[] }).events;
      sent.push(events);
      requests.push({
        events,
        keepalive: !!request!.keepalive,
        bytes: new TextEncoder().encode(JSON.stringify(request!.body)).length,
      });
      return answer(events);
    }) as Api["json"],
    raw: vi.fn(),
  };
  const log = { error: vi.fn(), warn: vi.fn() };
  const telemetry = createTelemetry({ api, sessionId: "s_1", clientSystem: () => SYSTEM, log });
  return { telemetry, sent, requests, log };
}

const accepted = async (events: { event_id: string }[]) => ({ accepted: events.map((e) => e.event_id), rejected: [] });

describe("telemetry sender", () => {
  it("sends queued events in one batch with the envelope", async () => {
    const { telemetry, sent } = setup(accepted);
    telemetry.track("app_opened", { stateAfter: { screen: "login" }, data: { restored: false } });
    telemetry.track("screen_viewed", { stateBefore: { screen: "login" }, stateAfter: { screen: "settings" } });
    await telemetry.flush();
    expect(sent).toHaveLength(1);
    expect(sent[0].map((e) => e.event)).toEqual(["app_opened", "screen_viewed"]);
    expect(sent[0][0]).toMatchObject({ session_id: "s_1", client_system: SYSTEM, user_id: null });
  });

  it("does not send an event that fails its catalog, and logs it as an error", async () => {
    const { telemetry, sent, log } = setup(accepted);
    telemetry.track("made_up");
    await telemetry.flush();
    expect(sent).toHaveLength(0);
    expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/made_up/));
  });

  it("resends a failed batch with the same event ids", async () => {
    let fail = true;
    const { telemetry, sent } = setup(async (events) => {
      if (fail) throw new ApiError(0, "network", "down");
      return accepted(events);
    });
    telemetry.track("app_opened", { stateAfter: { screen: "login" }, data: { restored: false } });
    await telemetry.flush();
    fail = false;
    await telemetry.flush();
    expect(sent).toHaveLength(2);
    expect(sent[1][0].event_id).toBe(sent[0][0].event_id);
  });

  it("drops a deleted user's events, queued or in a send that fails later, and keeps the others", async () => {
    let failSend = (): void => undefined;
    let down = true;
    const { telemetry, sent, log } = setup((events) =>
      down
        ? new Promise((_, reject) => (failSend = () => reject(new ApiError(0, "network", "down"))))
        : accepted(events),
    );
    const view = (userId: string | null) => {
      telemetry.setUserId(userId);
      telemetry.track("screen_viewed", { stateBefore: { screen: "login" }, stateAfter: { screen: "settings" } });
    };
    view(null);
    view("1");
    const sending = telemetry.flush();
    view("1");
    view("2");
    telemetry.forgetUser("1");
    failSend();
    await sending;
    down = false;
    await telemetry.flush();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject([{ user_id: null }, { user_id: "2" }]);
    expect(log.error).not.toHaveBeenCalled();
  });

  it(`drops a batch after ${sending.max_attempts} failed sends`, async () => {
    const { telemetry, sent, log } = setup(async () => {
      throw new ApiError(0, "network", "down");
    });
    telemetry.track("app_opened", { stateAfter: { screen: "login" }, data: { restored: false } });
    for (let i = 0; i < sending.max_attempts + 2; i++) await telemetry.flush();
    expect(sent).toHaveLength(sending.max_attempts);
    expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/dropped 1 events/));
  });

  it("logs events the service rejected and never resends them", async () => {
    const { telemetry, sent, log } = setup(async (events) => {
      throw new ApiError(422, "http_422", "rejected", {
        accepted: [],
        rejected: [{ index: 0, event_id: events[0].event_id, errors: ["bad"] }],
      });
    });
    telemetry.track("app_opened", { stateAfter: { screen: "login" }, data: { restored: false } });
    await telemetry.flush();
    await telemetry.flush();
    expect(sent).toHaveLength(1);
    expect(log.error).toHaveBeenCalledWith(expect.stringMatching(/rejected app_opened.*bad/));
  });

  it("sends at once when the queue fills a batch", async () => {
    const { telemetry, sent } = setup(accepted);
    for (let i = 0; i < sending.batch_size; i++)
      telemetry.track("app_opened", { stateAfter: { screen: "login" }, data: { restored: false } });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toHaveLength(sending.batch_size);
  });

  it("sends one request at a time, each event once, however many flushes overlap", async () => {
    let open = 0;
    let most = 0;
    const { telemetry, sent } = setup(async (events) => {
      most = Math.max(most, ++open);
      await new Promise((resolve) => setTimeout(resolve, 1));
      open--;
      return accepted(events);
    });
    // Each full batch starts a flush of its own, and three more overlap them.
    for (let i = 0; i < sending.batch_size * 3; i++) {
      telemetry.track("app_opened", { stateAfter: { screen: "login" }, data: { restored: false } });
      if (i % sending.batch_size === 1) void telemetry.flush();
    }
    await Promise.all([telemetry.flush(), telemetry.flush(), telemetry.flush()]);
    await vi.waitFor(() => expect(sent.flat()).toHaveLength(sending.batch_size * 3));
    expect(most).toBe(1);
    const ids = sent.flat().map((e) => e.event_id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("tries a failed batch once for all the flushes that waited on it", async () => {
    const { telemetry, sent } = setup(async () => {
      throw new ApiError(0, "network", "down");
    });
    telemetry.track("app_opened", { stateAfter: { screen: "login" }, data: { restored: false } });
    await Promise.all([telemetry.flush(), telemetry.flush(), telemetry.flush()]);
    expect(sent).toHaveLength(1);
  });

  it("sends all it can at once when the page hides, without waiting on a request in flight", async () => {
    const never = new Promise<never>(() => undefined);
    const { telemetry, requests } = setup(() => never);
    const track = () => telemetry.track("app_opened", { stateAfter: { screen: "login" }, data: { restored: false } });
    track();
    void telemetry.flush(); // stays in flight: the page closes before it answers
    for (let i = 0; i < sending.batch_size * 2 + 1; i++) track();
    telemetry.sendOnHide();
    const onHide = requests.slice(1);
    expect(onHide.length).toBeGreaterThanOrEqual(3);
    expect(onHide.every((r) => r.keepalive && r.events.length <= sending.batch_size)).toBe(true);
    expect(onHide.flatMap((r) => r.events)).toHaveLength(sending.batch_size * 2 + 1);
  });

  it("keeps the page hide sends within the browser's keepalive limit, and the rest queued", async () => {
    const { telemetry, requests } = setup(accepted);
    const long = "x".repeat(900);
    const count = Math.ceil(sending.keepalive_max_bytes / long.length) + 10;
    for (let i = 0; i < count; i++)
      telemetry.track("client_error", {
        stateBefore: { screen: "login" },
        data: { error_code: "e", error_message: long },
      });
    const before = requests.flatMap((r) => r.events).length;
    telemetry.sendOnHide();
    const onHide = requests.filter((r) => r.keepalive);
    expect(onHide.length).toBeGreaterThan(0);
    expect(onHide.reduce((sum, r) => sum + r.bytes, 0)).toBeLessThanOrEqual(sending.keepalive_max_bytes);
    expect(before + onHide.flatMap((r) => r.events).length).toBeLessThan(count);
    await telemetry.flush();
    expect(requests.flatMap((r) => r.events)).toHaveLength(count);
  });
});
