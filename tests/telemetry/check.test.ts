import { describe, expect, it } from "vitest";
import { config } from "../../src/core/config";
import { checkEvent } from "../../src/telemetry/check";
import { exampleEvent } from "./examples";

const catalog = config["telemetry/events.json"];
const format = config["telemetry/format.json"];
const check = (event: ReturnType<typeof exampleEvent>) => checkEvent(event, catalog, format);

describe("website event check", () => {
  for (const spec of catalog.events)
    it(`accepts a valid ${spec.name}`, () => {
      expect(check(exampleEvent(spec.name))).toEqual([]);
    });

  it("rejects an event that is not in the catalog", () => {
    expect(check({ ...exampleEvent("screen_viewed"), event: "made_up" })).toEqual([
      expect.stringMatching(/not in configs/),
    ]);
  });

  it("rejects a server event name", () => {
    expect(check({ ...exampleEvent("screen_viewed"), event: format.server_events[0] })).toContainEqual(
      expect.stringMatching(/is a server event/),
    );
  });

  it("rejects an unknown screen, an unknown state field and a wrong type", () => {
    const event = exampleEvent("screen_viewed");
    expect(check({ ...event, state_after: { screen: "nowhere" } })).toContainEqual(
      expect.stringMatching(/is not a screen/),
    );
    expect(check({ ...event, state_after: { screen: "login", stray: 1 } })).toContainEqual(
      expect.stringMatching(/not a field/),
    );
    const listScreen = Object.entries(catalog.screens).find(([, s]) =>
      Object.values(s.fields).some((f) => f.type === "integer"),
    )!;
    const intField = Object.entries(listScreen[1].fields).find(([, f]) => f.type === "integer")![0];
    expect(check({ ...event, state_after: { screen: listScreen[0], [intField]: "many" } })).toContainEqual(
      expect.stringMatching(/must be an integer/),
    );
  });

  it("rejects state an event may not have, and a missing user", () => {
    const opened = exampleEvent("app_opened");
    expect(check({ ...opened, state_before: { screen: "login" } })).toContainEqual("state_before must be absent");
    const needsUser = catalog.events.find((e) => e.requires_user)!;
    expect(check({ ...exampleEvent(needsUser.name), user_id: null })).toContainEqual(`${needsUser.name} needs user_id`);
  });

  it("rejects a missing required data field and an unknown one", () => {
    const withRequired = catalog.events.find((e) => Object.values(e.fields).some((f) => f.required))!;
    const event = exampleEvent(withRequired.name);
    const [required] = Object.entries(withRequired.fields).find(([, f]) => f.required)!;
    const { [required]: _dropped, ...rest } = event.event_data!;
    void _dropped;
    expect(check({ ...event, event_data: rest })).toContainEqual(`event_data.${required} is required`);
    expect(check({ ...event, event_data: { ...event.event_data, stray: "x" } })).toContainEqual(
      expect.stringMatching(/stray is not a field/),
    );
  });
});
