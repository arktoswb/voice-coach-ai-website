// Checks a website event against its own catalog (configs/telemetry/events.json) and
// against the client event format the service checks (configs/telemetry/format.json).
// An event that fails is a bug in the website.

import type { EventsConfig, TelemetryFormat } from "../core/config";

export type FieldValue = string | number | boolean;
export type Flat = Record<string, FieldValue>;
export type ScreenState = { screen: string } & Flat;

/** An event as the website sends it to POST /telemetry/events. */
export interface ClientEvent {
  event_id: string;
  event: string;
  client_system: Record<string, string | number>;
  time_user: string;
  session_id: string;
  user_id: string | null;
  state_before?: ScreenState;
  state_after?: ScreenState;
  event_data?: Flat;
}

type FieldSpec = { type: string; values?: string[]; max_length?: number };

function checkValue(where: string, value: unknown, spec: FieldSpec): string[] {
  switch (spec.type) {
    case "string":
      if (typeof value !== "string") return [`${where} must be a string`];
      if (spec.max_length !== undefined && value.length > spec.max_length)
        return [`${where} is longer than ${spec.max_length}`];
      return [];
    case "integer":
      return Number.isInteger(value) ? [] : [`${where} must be an integer`];
    case "boolean":
      return typeof value === "boolean" ? [] : [`${where} must be a boolean`];
    case "enum":
      return typeof value === "string" && spec.values?.includes(value)
        ? []
        : [`${where} must be one of ${spec.values?.join(", ")}`];
    default:
      return [`${where} has unknown type ${spec.type}`];
  }
}

function checkFormat(where: string, object: Record<string, unknown>, format: TelemetryFormat): string[] {
  const errors: string[] = [];
  const pattern = new RegExp(format.name_pattern);
  const keys = Object.keys(object);
  if (keys.length > format.max_fields) errors.push(`${where} has more than ${format.max_fields} fields`);
  for (const key of keys) {
    const value = object[key];
    if (!pattern.test(key)) errors.push(`${where}.${key}: field names are snake_case`);
    if (typeof value === "string") {
      if (value.length > format.max_string_length) errors.push(`${where}.${key} is too long`);
    } else if (typeof value !== "number" && typeof value !== "boolean") {
      errors.push(`${where}.${key} must be a string, a number or a boolean`);
    }
  }
  return errors;
}

export function checkEvent(event: ClientEvent, catalog: EventsConfig, format: TelemetryFormat): string[] {
  const errors: string[] = [];
  if (!new RegExp(format.name_pattern).test(event.event)) errors.push(`event name ${event.event} is not snake_case`);
  if (format.server_events.includes(event.event)) errors.push(`${event.event} is a server event`);
  const spec = catalog.events.find((e) => e.name === event.event);
  if (!spec) return [...errors, `${event.event} is not in configs/telemetry/events.json`];
  if (spec.requires_user && !event.user_id) errors.push(`${event.event} needs user_id`);

  for (const part of ["state_before", "state_after"] as const) {
    const rule = spec[part];
    const state = event[part];
    if (!rule) {
      if (state !== undefined) errors.push(`${part} must be absent`);
      continue;
    }
    if (!state) {
      errors.push(`${part} is required`);
      continue;
    }
    errors.push(...checkFormat(part, state, format));
    const screen = catalog.screens[state.screen];
    if (!screen) {
      errors.push(`${part}.screen ${String(state.screen)} is not a screen`);
      continue;
    }
    if (rule.screens !== "any" && !rule.screens.includes(state.screen))
      errors.push(`${part}.screen must be one of ${rule.screens.join(", ")}`);
    for (const field of rule.required) if (!(field in state)) errors.push(`${part}.${field} is required`);
    for (const [key, value] of Object.entries(state)) {
      if (key === "screen") continue;
      const fieldSpec = screen.fields[key];
      if (!fieldSpec) errors.push(`${part}.${key} is not a field of screen ${state.screen}`);
      else errors.push(...checkValue(`${part}.${key}`, value, fieldSpec));
    }
  }

  const data = event.event_data ?? {};
  errors.push(...checkFormat("event_data", data, format));
  for (const [key, fieldSpec] of Object.entries(spec.fields))
    if (fieldSpec.required && !(key in data)) errors.push(`event_data.${key} is required`);
  for (const [key, value] of Object.entries(data)) {
    const fieldSpec = spec.fields[key];
    if (!fieldSpec) errors.push(`event_data.${key} is not a field of ${event.event}`);
    else errors.push(...checkValue(`event_data.${key}`, value, fieldSpec));
  }
  return errors;
}
