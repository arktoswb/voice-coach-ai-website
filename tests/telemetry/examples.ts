// Valid events built from configs/telemetry/events.json itself, so tests follow the catalog.
import { config } from "../../src/core/config";
import type { ClientEvent, Flat, ScreenState } from "../../src/telemetry/check";

const catalog = config["telemetry/events.json"];
type FieldSpec = { type: string; values?: string[] };

export function exampleValue(spec: FieldSpec): string | number | boolean {
  switch (spec.type) {
    case "integer":
      return 1;
    case "boolean":
      return true;
    case "enum":
      return spec.values![0];
    default:
      return "x";
  }
}

function exampleState(rule: { screens: "any" | string[]; required: string[] }): ScreenState {
  const screen = rule.screens === "any" ? Object.keys(catalog.screens)[0] : rule.screens[0];
  const state: ScreenState = { screen };
  for (const field of rule.required) state[field] = exampleValue(catalog.screens[screen].fields[field]);
  return state;
}

export function exampleEvent(name: string): ClientEvent {
  const spec = catalog.events.find((e) => e.name === name)!;
  const data: Flat = {};
  for (const [key, field] of Object.entries(spec.fields)) if (field.required) data[key] = exampleValue(field);
  return {
    event_id: "0b6f1c1e-6a3e-4f5e-9d7c-2f7f6a2a4b10",
    event: name,
    client_system: { client: "website" },
    time_user: "2026-12-07T10:15:02.300+01:00",
    session_id: "s_1",
    user_id: spec.requires_user ? "1" : null,
    ...(spec.state_before ? { state_before: exampleState(spec.state_before) } : {}),
    ...(spec.state_after ? { state_after: exampleState(spec.state_after) } : {}),
    ...(Object.keys(data).length ? { event_data: data } : {}),
  };
}
