// The only code that reads configs/. Every JSON file there has a typed model in
// CONFIG_FILES below, and loading fails on a file without one or a model without a file.
// Vite bundles the files at build time, so the browser never fetches them.

import { z } from "zod";
import { PassedDataSchema } from "../data/shapes";

const hexColor = z.string().regex(/^#[0-9a-f]{6}$/, "a color is #rrggbb, lowercase");
const version = z.string().regex(/^\d+\.\d+\.\d+$/, "a version is MAJOR.MINOR.PATCH");
const nameRe = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
const snakeName = z.string().regex(nameRe, "a name is snake_case");

// versions.json

const VersionsSchema = z
  .object({
    rules: z.array(z.string()),
    versions: z
      .array(
        z.object({
          version,
          status: z.enum(["development", "released"]),
          released_on: z.string().optional(),
          changes: z.array(z.string()).min(1),
          compatibility: z.string().optional(),
        }),
      )
      .min(1),
  })
  .superRefine((value, ctx) => {
    const dev = value.versions.filter((v) => v.status === "development");
    if (dev.length > 1) ctx.addIssue({ code: "custom", message: "at most one version in development" });
    if (dev.length === 1 && value.versions.at(-1)?.status !== "development")
      ctx.addIssue({ code: "custom", message: "the version in development is the last entry" });
  });

// system/

const ServiceSchema = z.object({
  description: z.string(),
  base_url: z.url(),
  api_version: version,
  headers: z.object({
    api_version: z.string(),
    client_version: z.string(),
    client_system: z.string(),
    session_id: z.string(),
    client_time: z.string(),
    service_api_version: z.string(),
  }),
  request_timeout_seconds: z.number().positive(),
});

const DevServerSchema = z.object({
  description: z.string(),
  host: z.string(),
  port: z.number().int().positive(),
});

const WebToolsSchema = z.object({
  description: z.string(),
  host: z.string(),
  port: z.number().int().positive(),
  tools: z.array(z.enum(["replay", "themes"])).min(1),
});

const ShellSchema = z.object({
  description: z.string(),
  overlay_transition_ms: z.number().int().nonnegative(),
  settings_panel_min_width: z.number().int().positive(),
  toast_ms: z.number().int().positive(),
  error_toast_ms: z.number().int().positive(),
  theme_storage_key: z.string(),
  login_storage_key: z.string(),
});

const RoutesSchema = z
  .object({
    description: z.string(),
    home: snakeName,
    login: snakeName,
    over_param: snakeName,
    screens: z.record(
      snakeName,
      z.object({
        path: z.string().regex(/^(\/([a-z0-9-]+|\{[a-z0-9_]+\}))+$/, "a path is /words or /{field}, by segment"),
        query: z.array(snakeName),
        requires_login: z.boolean(),
        opens_as: snakeName.optional(),
      }),
    ),
  })
  .superRefine((value, ctx) => {
    for (const [screen, { opens_as }] of Object.entries(value.screens))
      if (opens_as && (!value.screens[opens_as] || value.screens[opens_as].opens_as))
        ctx.addIssue({ code: "custom", message: `${screen} opens as ${opens_as}, which a URL cannot open` });
    for (const screen of [value.home, value.login])
      if (!(screen in value.screens)) ctx.addIssue({ code: "custom", message: `${screen} has no route` });
    if (value.screens[value.login]?.requires_login)
      ctx.addIssue({ code: "custom", message: "the login screen cannot require a login" });
  });

const ThemesToolSchema = z.object({ description: z.string(), user_id: z.string(), data: PassedDataSchema });

const Frame = z.object({ width: z.number().int().positive(), height: z.number().int().positive() });

const ReplaySchema = z
  .object({
    description: z.string(),
    speeds: z.array(z.number().positive()).min(1),
    default_speed: z.number().positive(),
    max_gap_ms: z.number().int().positive(),
    messages: z.object({ ready: z.string(), load: z.string(), needs: z.string() }),
    message_origins: z.array(z.url()),
    frames: z.object({ desktop: Frame, tablet: Frame, phone: Frame }),
  })
  .refine((value) => value.speeds.includes(value.default_speed), "default_speed must be one of speeds");

// content/

const ColorRef = z.union([
  hexColor,
  z.string().regex(/^[a-z_]+_\d{1,3}$/, "a slot at an opacity: component_10"),
  z.null(),
]);

const THEME_SLOTS = [
  "bg",
  "text",
  "component",
  "window",
  "window_text",
  "window_component",
  "highlight",
  "window_highlight",
  "icon",
  "highlight_card",
  "highlight_tile",
] as const;

const ThemeColorsSchema = z.object(
  Object.fromEntries(THEME_SLOTS.map((slot) => [slot, hexColor])) as Record<
    (typeof THEME_SLOTS)[number],
    typeof hexColor
  >,
);

const ThemesSchema = z
  .object({
    description: z.string(),
    default: z.string(),
    slots: z.record(z.enum(THEME_SLOTS), z.string()),
    alphas: z.partialRecord(z.enum(THEME_SLOTS), z.array(z.number().int().min(1).max(99))),
    icon_alphas: z.record(z.string(), z.number().int().min(1).max(100)),
    error: z.object({
      description: z.string(),
      color: hexColor,
      bg_alpha: z.number().int().min(1).max(100),
      border_alpha: z.number().int().min(1).max(100),
    }),
    themes: z
      .array(
        z.object({
          id: snakeName,
          name: z.string().min(1),
          colors: ThemeColorsSchema,
          font: z.string(),
          font_sizes: z.object({
            small: z.number().positive(),
            body: z.number().positive(),
            title: z.number().positive(),
          }),
          shape: z.object({
            control_radius: z.number().nonnegative(),
            round_radius_percent: z.number().min(0).max(50),
            panel_radius: z.number().nonnegative(),
            control_padding_y: z.number().nonnegative(),
            control_padding_x: z.number().nonnegative(),
          }),
          border: ColorRef.optional(),
          selection: hexColor.optional(),
          action_card: z.object({
            radius: z.number().nonnegative(),
            tile_radius: z.number().nonnegative(),
            border: ColorRef,
            fill: ColorRef,
            frame: z.enum(["none", "corner_brackets"]),
            frame_color: ColorRef.optional(),
          }),
        }),
      )
      .min(1),
  })
  .superRefine((value, ctx) => {
    const ids = value.themes.map((t) => t.id);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: "theme ids must be unique" });
    if (!ids.includes(value.default))
      ctx.addIssue({ code: "custom", message: `default theme ${value.default} is not listed` });
  });

const FontsSchema = z.object({
  description: z.string(),
  fonts: z.record(
    z.string(),
    z.object({
      family: z.string().optional(),
      stack: z.string(),
      files: z.partialRecord(z.enum(["400", "600", "700"]), z.string()),
      license: z.object({ name: z.string(), copyright: z.string(), file: z.string() }).optional(),
    }),
  ),
});

const UserMenuSchema = z.object({
  description: z.string(),
  items: z.array(
    z.object({
      id: z.enum([
        "artifacts",
        "session_log",
        "settings",
        "feature_request",
        "contact_message",
        "licenses",
        "logout",
        "delete_user",
      ]),
      label: z.string(),
      requires_login: z.boolean(),
    }),
  ),
});

const seconds = z.number().nonnegative();
const CommandSchema = z.object({
  when: z.enum(["playing", "paused", "any"]),
  phrases: z.array(z.string().min(1)).min(1),
});

const PlayerSchema = z
  .object({
    description: z.string(),
    commands: z.object({
      pause: CommandSchema,
      resume: CommandSchema,
      repeat: CommandSchema,
      next: CommandSchema,
      done: CommandSchema,
      exit: CommandSchema,
    }),
    listening: z.object({
      language: z.string(),
      after_speech_seconds: seconds,
      audio_wait_seconds: seconds,
      command_cooldown_seconds: seconds,
      settle_seconds: seconds,
      max_command_words: z.number().int().positive(),
      restart_seconds: seconds,
      max_failures: z.number().int().positive(),
      permission_wait_seconds: seconds,
      heard_seconds: seconds,
      heard_words: z.number().int().positive(),
    }),
    repeater: z.object({
      min_level: seconds,
      over_noise: seconds,
      silence_seconds: seconds,
      min_seconds: seconds,
      max_seconds: seconds,
      margin_seconds: seconds,
    }),
    answers: z.object({
      max_extra_words: z.number().int().nonnegative(),
      value_words: z.array(z.string().min(1)).min(1),
      changing_words: z.array(z.string().min(1)),
      ignored_words: z.array(z.string().min(1)).min(1),
      same_words: z.record(z.string(), z.string().min(1)),
      signs: z.record(z.string().min(1), z.string().min(1)),
      numbers: z.record(z.string(), z.number().int().nonnegative()),
      scales: z.record(z.string(), z.number().int().positive()),
    }),
    timing: z.object({
      tick_ms: z.number().int().positive(),
      ready_seconds: z.number().int().nonnegative(),
      count_down_from: z.number().int().nonnegative(),
      count_down_min_step_seconds: seconds,
      after_answer_seconds: seconds,
      suspended_after_seconds: z.number().positive(),
    }),
    speech: z.object({
      max_wait_seconds: z.number().positive(),
      audio_start_seconds: z.number().positive(),
      kept_lines: z.number().int().positive(),
    }),
  })
  .superRefine(({ commands }, ctx) => {
    const phrases = Object.values(commands).flatMap((command) => command.phrases);
    if (new Set(phrases).size !== phrases.length)
      ctx.addIssue({ code: "custom", message: "a phrase belongs to one command, once" });
  });

const ArtifactEditingSchema = z.object({
  description: z.string(),
  limits: z.object({
    max_steps: z.number().int().positive(),
    title_max_length: z.number().int().positive(),
    description_max_length: z.number().int().positive(),
    text_max_length: z.number().int().positive(),
    answer_max_length: z.number().int().positive(),
    max_seconds: z.number().int().positive(),
    max_reps: z.number().int().positive(),
  }),
  defaults: z.object({ seconds: z.number().int().positive(), reps: z.number().int().positive() }),
  reps_by: z.number().int().positive(),
  seconds_by: z
    .array(z.object({ from: z.number().int().nonnegative(), by: z.number().int().positive() }))
    .refine(
      (steps) => steps[0]?.from === 0 && steps.every(({ from }, i) => i === 0 || from > steps[i - 1].from),
      "seconds_by starts from 0, and goes up",
    ),
  save_after_seconds: z.number().positive(),
});

const AiRequestsSchema = z.object({
  description: z.string(),
  max_prompt_length: z.number().int().positive(),
  suggestions: z.object({
    start_ms: z.number().int().positive(),
    type_ms: z.number().int().positive(),
    erase_ms: z.number().int().positive(),
    shown_ms: z.number().int().positive(),
    between_ms: z.number().int().positive(),
  }),
});

const FeedbackSchema = z.object({
  description: z.string(),
  enabled_by: z.string().regex(/^VITE_[A-Z0-9_]+$/),
  max_message_length: z.number().int().positive(),
  max_name_length: z.number().int().positive(),
  max_email_length: z.number().int().positive(),
});

const SessionLogSchema = z.object({ description: z.string(), max_text_length: z.number().int().positive() });

/** Problems that stop voice from working in the player, as player_issue and player_issue_resolved record them. */
export const PLAYER_ISSUES = [
  "microphone_denied",
  "microphone_missing",
  "insecure_page",
  "speech_recognition_unsupported",
  "speech_recognition_failed",
  "audio_autoplay_blocked",
  "speech_audio_failed",
] as const;
export type PlayerIssue = (typeof PLAYER_ISSUES)[number];

// Text is free-form by place; code reads the keys it needs through text() in text.ts.
type TextTree = { [key: string]: string | TextTree };
const TextSchema: z.ZodType<TextTree> = z.lazy(() => z.record(z.string(), z.union([z.string(), TextSchema])));

// telemetry/

const FieldTypeSchema = z.enum(["string", "integer", "boolean", "enum"]);

const ScreenFieldSchema = z.object({
  type: FieldTypeSchema,
  description: z.string(),
  values: z.array(z.string()).optional(),
});

const StateRuleSchema = z.union([
  z.null(),
  z.object({
    screens: z.union([z.literal("any"), z.array(snakeName)]),
    required: z.array(snakeName),
  }),
]);

const EventsSchema = z
  .object({
    description: z.string(),
    screens: z.record(snakeName, z.object({ description: z.string(), fields: z.record(snakeName, ScreenFieldSchema) })),
    events: z.array(
      z.object({
        name: snakeName,
        description: z.string(),
        requires_user: z.boolean(),
        state_before: StateRuleSchema,
        state_after: StateRuleSchema,
        fields: z.record(
          snakeName,
          ScreenFieldSchema.extend({ required: z.boolean(), max_length: z.number().int().positive().optional() }),
        ),
      }),
    ),
  })
  .superRefine((value, ctx) => {
    for (const event of value.events) {
      for (const rule of [event.state_before, event.state_after]) {
        if (!rule || rule.screens === "any") continue;
        for (const screen of rule.screens) {
          const known = value.screens[screen];
          if (!known) {
            ctx.addIssue({ code: "custom", message: `${event.name}: unknown screen ${screen}` });
            continue;
          }
          for (const field of rule.required)
            if (!(field in known.fields))
              ctx.addIssue({ code: "custom", message: `${event.name}: screen ${screen} has no field ${field}` });
        }
      }
    }
  });

const TelemetryFormatSchema = z.object({
  description: z.string(),
  name_pattern: z.string(),
  max_fields: z.number().int().positive(),
  max_string_length: z.number().int().positive(),
  max_events_per_request: z.number().int().positive(),
  server_events: z.array(snakeName),
});

const ClientSystemSchema = z.object({
  description: z.string(),
  client: snakeName,
  collect: z.array(
    z.enum([
      "device_type",
      "device_model",
      "os",
      "os_version",
      "browser",
      "browser_version",
      "language",
      "screen_width",
      "screen_height",
    ]),
  ),
});

const SendingSchema = z.object({
  description: z.string(),
  batch_size: z.number().int().positive(),
  flush_interval_ms: z.number().int().positive(),
  max_attempts: z.number().int().positive(),
  max_queue: z.number().int().positive(),
  keepalive_max_bytes: z.number().int().positive(),
  session_storage_key: z.string(),
});

export const CONFIG_FILES = {
  "versions.json": VersionsSchema,
  "system/service.json": ServiceSchema,
  "system/dev_server.json": DevServerSchema,
  "system/shell.json": ShellSchema,
  "system/routes.json": RoutesSchema,
  "web_tools/replay.json": ReplaySchema,
  "web_tools/themes.json": ThemesToolSchema,
  "web_tools/web_tools.json": WebToolsSchema,
  "content/themes.json": ThemesSchema,
  "content/fonts.json": FontsSchema,
  "content/user_menu.json": UserMenuSchema,
  "content/player.json": PlayerSchema,
  "content/session_log.json": SessionLogSchema,
  "content/artifact_editing.json": ArtifactEditingSchema,
  "content/ai_requests.json": AiRequestsSchema,
  "content/feedback.json": FeedbackSchema,
  "content/text.json": TextSchema,
  "telemetry/events.json": EventsSchema,
  "telemetry/format.json": TelemetryFormatSchema,
  "telemetry/client_system.json": ClientSystemSchema,
  "telemetry/sending.json": SendingSchema,
} as const;

type Files = typeof CONFIG_FILES;
export type Config = { [K in keyof Files]: z.infer<Files[K]> };

export type ThemesConfig = Config["content/themes.json"];
export type Theme = ThemesConfig["themes"][number];
export type ThemeSlot = (typeof THEME_SLOTS)[number];
export type FontsConfig = Config["content/fonts.json"];
export type EventsConfig = Config["telemetry/events.json"];
export type TelemetryFormat = Config["telemetry/format.json"];
export type TextConfig = TextTree;
export type PlayerCommand = keyof Config["content/player.json"]["commands"];
export { THEME_SLOTS };

/** Checks raw files against CONFIG_FILES. Keys are paths under configs/. */
export function loadConfig(raw: Record<string, unknown>): Config {
  const problems: string[] = [];
  for (const path of Object.keys(raw)) if (!(path in CONFIG_FILES)) problems.push(`${path}: no model in CONFIG_FILES`);

  const out: Record<string, unknown> = {};
  for (const [path, schema] of Object.entries(CONFIG_FILES)) {
    if (!(path in raw)) {
      problems.push(`${path}: file missing`);
      continue;
    }
    const parsed = (schema as z.ZodType).safeParse(raw[path]);
    if (parsed.success) out[path] = parsed.data;
    else problems.push(`${path}: ${z.prettifyError(parsed.error)}`);
  }

  // Cross-file rules.
  if (problems.length === 0) {
    const cfg = out as Config;
    const fonts = cfg["content/fonts.json"].fonts;
    for (const theme of cfg["content/themes.json"].themes)
      if (!(theme.font in fonts))
        problems.push(`content/themes.json: theme ${theme.id} names unknown font ${theme.font}`);
    const events = cfg["telemetry/events.json"];
    const format = cfg["telemetry/format.json"];
    for (const event of events.events)
      if (format.server_events.includes(event.name))
        problems.push(`telemetry/events.json: ${event.name} is a server event name`);
    for (const [screen, route] of Object.entries(cfg["system/routes.json"].screens)) {
      const fields = [...route.path.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).concat(route.query);
      if (!(screen in events.screens)) problems.push(`system/routes.json: unknown screen ${screen}`);
      else
        for (const field of fields)
          if (!(field in events.screens[screen].fields))
            problems.push(`system/routes.json: screen ${screen} has no field ${field}`);
    }
  }

  if (problems.length > 0) throw new Error(`Bad configs:\n${problems.join("\n")}`);
  return out as Config;
}

/** The configs/ files as Vite bundles them, keyed by path under configs/. */
export function bundledConfigFiles(): Record<string, unknown> {
  const modules = import.meta.glob("../../configs/**/*.json", { eager: true, import: "default" });
  return Object.fromEntries(
    Object.entries(modules).map(([path, value]) => [path.replace("../../configs/", ""), value]),
  );
}

export const config: Config = loadConfig(bundledConfigFiles());

/** Whether whoever runs the website turned the feature request and contact forms on. */
export const feedbackEnabled = (): boolean => import.meta.env[config["content/feedback.json"].enabled_by] === "true";

/** The website's own version: the last entry of configs/versions.json. */
export const clientVersion: string = config["versions.json"].versions.at(-1)!.version;
