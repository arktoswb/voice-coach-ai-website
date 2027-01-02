// The data screens show, in the service's own shapes from API_USER.md and
// COACH_ARTIFACT_SCHEMA.md, by the names screens ask for it. Live, it comes from the
// service; in replay, it is passed in with the session in the same shapes, so it is
// checked here, leniently: fields that screens do not use are kept as they are.

import { z } from "zod";

const Id = z.union([z.string(), z.number()]);

const UserSchema = z.looseObject({ id: Id, name: z.string() });

const StepMediaSchema = z.looseObject({ id: z.string(), kind: z.enum(["image", "video"]) });

const StepSchema = z.looseObject({
  text: z.string(),
  seconds: z.number().optional(),
  reps: z.number().optional(),
  answer: z.string().optional(),
  /** What AI drew of it. */
  media: StepMediaSchema.nullish(),
});

const ArtifactSchema = z.looseObject({
  id: Id,
  updated_at: z.string().optional(),
  document: z.looseObject({
    title: z.string(),
    description: z.string(),
    steps: z.array(StepSchema),
    playlist: z.looseObject({ shuffle: z.boolean(), random: z.boolean(), repeat: z.boolean() }),
    /** What the remake box suggests to ask for. */
    remake_placeholders: z.array(z.string()).optional(),
    ai_can_read: z.boolean(),
  }),
});

const LogEntrySchema = z.looseObject({
  id: Id,
  text: z.string(),
  created_at: z.string(),
});

const ExamplePromptSchema = z.looseObject({ id: z.string(), title: z.string(), prompt: z.string() });

const VoiceCatalogSchema = z.looseObject({
  default: z.string(),
  voices: z.array(z.looseObject({ id: z.string(), name: z.string() })),
});

export type UserSummary = z.infer<typeof UserSchema>;
export type ArtifactStep = z.infer<typeof StepSchema>;
export type StepMedia = z.infer<typeof StepMediaSchema>;
export type MediaKind = StepMedia["kind"];
export type Artifact = z.infer<typeof ArtifactSchema>;
export type LogEntry = z.infer<typeof LogEntrySchema>;
export type ExamplePrompt = z.infer<typeof ExamplePromptSchema>;
export type VoiceCatalog = z.infer<typeof VoiceCatalogSchema>;

/** Every kind of data a screen can ask the data layer for. */
export interface DataKinds {
  /** Every user, to pick one to log in as. */
  login_users: UserSummary[];
  example_prompts: ExamplePrompt[];
  voices: VoiceCatalog;
  /** The logged-in user's artifacts, newest first. */
  artifacts: Artifact[];
  /** The logged-in user's Session Log entries, newest first. */
  session_log: LogEntry[];
}

export type DataKind = keyof DataKinds;

/** The kinds that are the same for every user. */
export const CONTENT_KINDS = ["login_users", "example_prompts", "voices"] as const;
/** The kinds each user has their own of. */
export const USER_KINDS = ["artifacts", "session_log"] as const;

/** Data passed in with a session, as it is now: integration_docs/REPLAY.md. */
export const PassedDataSchema = z.object({
  users: z.record(z.string(), z.object({ theme: z.string().optional(), voice_id: z.string().optional() })).optional(),
  artifacts: z.record(z.string(), z.array(ArtifactSchema)).optional(),
  session_log: z.record(z.string(), z.array(LogEntrySchema)).optional(),
  /** Images and videos of steps by id, as data URLs, so showing one calls nothing. */
  media: z.record(z.string(), z.string().regex(/^data:(image|video)\//, "media is a data URL")).optional(),
  content: z
    .object({
      login_users: z.array(UserSchema).optional(),
      example_prompts: z.array(ExamplePromptSchema).optional(),
      voices: VoiceCatalogSchema.optional(),
    })
    .optional(),
});

export type PassedData = z.infer<typeof PassedDataSchema>;

// The answers only live mode reads.

export interface UserSettings {
  theme: string;
  voice_id: string;
}

export interface LoginAnswer {
  token: string;
  user: UserSummary & { settings: UserSettings };
}

export interface ArtifactTask {
  task_id: string;
  status: "pending" | "succeeded" | "failed";
  prompt: string;
  /** The artifact to remake. Null for a create. */
  artifact_id?: string | number | null;
  /** Once succeeded. new also for a remake whose request no longer fit its artifact, which is kept. */
  saved_as?: "new" | "replaced" | null;
  /** Once succeeded, unless it was deleted since. */
  artifact: Artifact | null;
  error: { code: string; message: string } | null;
  client_polling: { interval_seconds: number; give_up_after_seconds: number } | null;
}

/** An image a drawing can take its style from, as the service offers it for a step. */
export interface MediaReference {
  /** Sent back as it is to draw with this one. */
  reference: { type: string; id: string };
  source: "this_artifact" | "other_artifact" | "default";
  /** The text of the step it is on, or a default image's name. */
  name: string;
  /** A path on the service. */
  still_url: string;
}

/** A task that draws one step. */
export interface StepMediaTask {
  task_id: string;
  status: "pending" | "succeeded" | "failed";
  /** Once succeeded. */
  media: StepMedia | null;
  error: { code: string; message: string } | null;
  client_polling: { interval_seconds: number; give_up_after_seconds: number } | null;
}

/** An artifact's content as a client saves it: the service sets the rest of the document itself. */
export function contentOf({ document }: Artifact): Record<string, unknown> {
  const content: Record<string, unknown> = { ...document };
  delete content.schema_version;
  delete content.ai_can_read;
  return content;
}

/** The fields telemetry records for an open artifact, from its document. */
export function artifactFields(artifact: Artifact) {
  const { title, steps, ai_can_read, playlist } = artifact.document;
  return {
    artifact_title: title,
    ...(artifact.updated_at === undefined ? {} : { artifact_updated_at: artifact.updated_at }),
    step_count: steps.length,
    ai_can_read,
    shuffle: playlist.shuffle,
    random: playlist.random,
    repeat: playlist.repeat,
  };
}

/** The artifact with this id. Telemetry and URLs hold ids as text. */
export function artifactById(artifacts: Artifact[], id: unknown): Artifact | undefined {
  return artifacts.find((artifact) => String(artifact.id) === String(id));
}
