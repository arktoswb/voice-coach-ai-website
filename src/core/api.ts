// The client of the service. Every call sends the API version the website is built
// against, its own version, and the telemetry headers that server events take their
// envelope from (TELEMETRY.md in the service repo). Errors come back as ApiError, in
// the service's one error shape.

import { clientSystem, type ClientSystem } from "./clientSystem";
import { clientVersion, config } from "./config";
import { localIsoWithOffset } from "./time";

export class ApiError extends Error {
  /** HTTP status, or 0 when the request never got an answer. */
  readonly status: number;
  /** The service's stable error code, or network, timeout, replay_mode, bad_response, cancelled. */
  readonly code: string;
  readonly body: unknown;

  constructor(status: number, code: string, message: string, body?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

export interface ApiRequest {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** Kept by the browser after the page closes, as when telemetry flushes on pagehide. */
  keepalive?: boolean;
  /** The login this call belongs to, when it may be sent after another one began. Else the current one. */
  token?: string;
  /** Cancels the call, the reading of its body included. */
  signal?: AbortSignal;
}

export interface Api {
  /** Answers the parsed JSON body, or null for an empty one. */
  json<T>(path: string, request?: ApiRequest): Promise<T>;
  /** Answers the raw response, for bodies that are not JSON, such as speech audio. */
  raw(path: string, request?: ApiRequest): Promise<Response>;
}

export interface ApiContext {
  sessionId: string;
  /** The login token, sent as Authorization: Bearer when present. */
  token: () => string | null;
  clientSystem?: () => ClientSystem;
  now?: () => Date;
  fetch?: typeof fetch;
}

export function createApi(context: ApiContext): Api {
  const service = config["system/service.json"];
  const names = service.headers;
  const doFetch = context.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));

  /**
   * Sends a call and answers its successful response with the deadline still running,
   * so a body read after it is cut off too; done() ends the deadline. An error answer's
   * body is read here, under the deadline.
   */
  async function send(path: string, request: ApiRequest): Promise<{ response: Response; done: () => void }> {
    const headers: Record<string, string> = {
      [names.api_version]: service.api_version,
      [names.client_version]: clientVersion,
      [names.client_system]: JSON.stringify((context.clientSystem ?? clientSystem)()),
      [names.session_id]: context.sessionId,
      [names.client_time]: localIsoWithOffset(context.now?.() ?? new Date()),
    };
    const token = request.token ?? context.token();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (request.body !== undefined) headers["Content-Type"] = "application/json";

    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), service.request_timeout_seconds * 1000);
    const done = () => clearTimeout(timer);
    request.signal?.addEventListener("abort", () => abort.abort(), { once: true });
    if (request.signal?.aborted) abort.abort();
    try {
      const response = await doFetch(service.base_url + path, {
        method: request.method ?? "GET",
        headers,
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
        keepalive: request.keepalive,
        signal: abort.signal,
      });
      if (!response.ok) {
        const error = await errorFrom(response);
        if (abort.signal.aborted) throw cutOff(request);
        throw error;
      }
      return { response, done };
    } catch (error) {
      done();
      if (error instanceof ApiError) throw error;
      if (abort.signal.aborted) throw cutOff(request);
      throw new ApiError(0, "network", error instanceof Error ? error.message : "Network error");
    }
  }

  async function raw(path: string, request: ApiRequest = {}): Promise<Response> {
    // The body is the caller's to read, for as long as it takes, such as streamed audio.
    const { response, done } = await send(path, request);
    done();
    return response;
  }

  async function json<T>(path: string, request: ApiRequest = {}): Promise<T> {
    const { response, done } = await send(path, request);
    let body: string;
    try {
      body = await response.text();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") throw cutOff(request);
      throw new ApiError(0, "network", error instanceof Error ? error.message : "Network error");
    } finally {
      done();
    }
    if (!body) return null as T;
    try {
      return JSON.parse(body) as T;
    } catch {
      throw new ApiError(
        response.status,
        "bad_response",
        "The service answered with something that is not JSON.",
        body,
      );
    }
  }

  return { json, raw };
}

/** An image or video, or its still, which an element loads by itself: the service asks for no headers there. */
export const mediaUrl = (id: string, still = false): string =>
  fileUrl(`/media/${encodeURIComponent(id)}${still ? "/still" : ""}`);

/** The same for a path the service gave, such as a reference image's. */
export const fileUrl = (path: string): string => config["system/service.json"].base_url + path;

const cutOff = ({ signal }: ApiRequest) =>
  signal?.aborted
    ? new ApiError(0, "cancelled", "The call was cancelled.")
    : new ApiError(0, "timeout", "The service did not answer in time.");

// The service's error shape: {"error": {"code", "message", ...}}. FastAPI's own 422
// answers {"detail": [...]} instead, for a body that does not match the endpoint.
async function errorFrom(response: Response): Promise<ApiError> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  const error = (body as { error?: { code?: unknown; message?: unknown } } | undefined)?.error;
  if (error && typeof error.code === "string")
    return new ApiError(
      response.status,
      error.code,
      typeof error.message === "string" ? error.message : error.code,
      body,
    );
  if (body && typeof body === "object" && "detail" in body)
    return new ApiError(response.status, "request_invalid", "The service did not accept the request's fields.", body);
  return new ApiError(
    response.status,
    `http_${response.status}`,
    response.statusText || `HTTP ${response.status}`,
    body,
  );
}

/** The Api of replay mode: nothing reaches the service while a recorded session plays. */
export const replayApi: Api = {
  json: () => Promise.reject(new ApiError(0, "replay_mode", "Replay does not call the service.")),
  raw: () => Promise.reject(new ApiError(0, "replay_mode", "Replay does not call the service.")),
};
