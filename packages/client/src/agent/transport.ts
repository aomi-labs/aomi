import { AomiApiError, apiErrorFields, isRetryableStatus } from "../api-error";
import type { AomiHttpMethod, AomiRequestOptions } from "../types";
import type {
  SessionAction as Action,
  ActionResult,
  ErrorBody,
  EventPage,
  Session,
  SessionPage,
  StartTurnIntent,
} from "./types";

type RequestResponse = (
  method: AomiHttpMethod,
  path: string,
  options?: AomiRequestOptions,
) => Promise<Response>;

/**
 * Stable `code`s the public API returns when the request names an Agent the
 * caller cannot use. None of them is fixed by retrying with the same
 * credentials, and none of them means the conversation itself is gone.
 */
export type AgentAccessErrorCode =
  | "agent_not_found"
  | "agent_inactive"
  | "origin_not_allowed"
  | "agent_key_required"
  | "agent_key_not_scoped";

export class AgentApiError extends AomiApiError {
  override name = "AgentApiError";
  private guestRotation = false;

  /** Raised locally when the guest identity changes; never read from an upstream error code. */
  static guestIdentityChanged(): AgentApiError {
    const error = new AgentApiError(
      401,
      "guest_identity_changed",
      "The anonymous session expired. Start a fresh conversation.",
      false,
    );
    error.guestRotation = true;
    return error;
  }

  get isGuestIdentityChanged(): boolean {
    return this.guestRotation;
  }

  static readonly AGENT_ACCESS_CODES: readonly AgentAccessErrorCode[] = [
    "agent_not_found",
    "agent_inactive",
    "origin_not_allowed",
    "agent_key_required",
    "agent_key_not_scoped",
  ];

  /** The Agent access failure this error reports, if it is one. */
  get agentAccessCode(): AgentAccessErrorCode | undefined {
    return AgentApiError.AGENT_ACCESS_CODES.find((code) => code === this.code);
  }
}

export class AgentTransport {
  readonly sessions: AgentSessionsTransport;

  constructor(private readonly requestResponse: RequestResponse) {
    this.sessions = new AgentSessionsTransport(requestResponse);
  }

  start(
    intent: StartTurnIntent,
    options: {
      idempotencyKey?: string;
      paymentSignature?: string;
      apiKey?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<EventPage> {
    const sessionId = intent.sessionId;
    return this.json("POST", "/v1/agent/chat", {
      apiKey: options.apiKey,
      signal: options.signal,
      headers: {
        ...mutationHeaders(options),
        ...threadHeaders(sessionId),
      },
      body: intent,
    });
  }

  poll(
    sessionId: string,
    options: { cursor?: string; waitMs?: number; signal?: AbortSignal } = {},
  ): Promise<EventPage> {
    return this.json("GET", `/v1/agent/chat/${encodeURIComponent(sessionId)}`, {
      headers: threadHeaders(sessionId),
      signal: options.signal,
      query: {
        cursor: options.cursor,
        wait: Math.min(Math.max(options.waitMs ?? 0, 0), 25_000),
      },
    });
  }

  async stream(
    sessionId: string,
    options: { cursor?: string; signal: AbortSignal },
    onFrame: (event: string, data: unknown) => void,
  ): Promise<void> {
    const response = await this.requestResponse(
      "GET",
      `/v1/agent/chat/${encodeURIComponent(sessionId)}/stream`,
      {
        headers: { ...threadHeaders(sessionId), accept: "text/event-stream" },
        query: { cursor: options.cursor },
        signal: options.signal,
      },
    );
    if (!response.ok) {
      await parseAgentResponse(response);
      return;
    }
    if (
      !response.body ||
      !response.headers.get("content-type")?.includes("text/event-stream")
    ) {
      throw new TypeError("Expected an Agent event stream");
    }
    const reader = response.body.getReader();
    const cancel = () => {
      void reader.cancel().catch(() => {});
    };
    options.signal.addEventListener("abort", cancel, { once: true });
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (!options.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        // Axum emits LF; accept CRLF from conforming intermediaries too.
        let boundary: RegExpExecArray | null;
        while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
          const frame = buffer.slice(0, boundary.index);
          buffer = buffer.slice(boundary.index + boundary[0].length);
          let event = "message";
          const data: string[] = [];
          for (const line of frame.split(/\r?\n/)) {
            if (line.startsWith("event:")) event = line.slice(6).trimStart();
            if (line.startsWith("data:"))
              data.push(line.slice(5).replace(/^ /, ""));
          }
          if (data.length) onFrame(event, JSON.parse(data.join("\n")));
          if (options.signal.aborted) return;
        }
        if (buffer.length > 8 * 1024 * 1024)
          throw new TypeError("Agent stream frame too large");
      }
    } finally {
      options.signal.removeEventListener("abort", cancel);
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }

  interrupt(
    sessionId: string,
    turnId: string,
    idempotencyKey = randomIdempotencyKey(),
  ): Promise<EventPage> {
    return this.json(
      "POST",
      `/v1/agent/chat/${encodeURIComponent(sessionId)}/interrupt`,
      {
        headers: {
          "idempotency-key": idempotencyKey,
          ...threadHeaders(sessionId),
        },
        body: { turnId },
      },
    );
  }

  /** Add a follow-up to the running turn; `no_active_turn` when none runs. */
  steer(
    sessionId: string,
    message: string,
    idempotencyKey = randomIdempotencyKey(),
  ): Promise<EventPage> {
    return this.json(
      "POST",
      `/v1/agent/chat/${encodeURIComponent(sessionId)}/steer`,
      {
        headers: {
          "idempotency-key": idempotencyKey,
          ...threadHeaders(sessionId),
        },
        body: { message },
      },
    );
  }

  async respondToAction(
    sessionId: string,
    actionId: string,
    revision: number,
    result: ActionResult,
    idempotencyKey = randomIdempotencyKey(),
  ): Promise<Action> {
    const response = await this.json<{ action: Action }>(
      "POST",
      `/v1/agent/chat/${encodeURIComponent(sessionId)}/actions/${encodeURIComponent(actionId)}/result`,
      {
        headers: {
          "idempotency-key": idempotencyKey,
          ...threadHeaders(sessionId),
        },
        body: { revision, result },
      },
    );
    return response.action;
  }

  private async json<T>(
    method: AomiHttpMethod,
    path: string,
    options?: AomiRequestOptions,
  ): Promise<T> {
    return parseAgentResponse<T>(
      await this.requestResponse(method, path, options),
    );
  }
}

export class AgentSessionsTransport {
  constructor(private readonly requestResponse: RequestResponse) {}

  list(
    options: { cursor?: string; limit?: number; signal?: AbortSignal } = {},
  ): Promise<SessionPage> {
    return this.json("GET", "/v1/agent/sessions", {
      query: { cursor: options.cursor, limit: options.limit },
      signal: options.signal,
    });
  }

  /**
   * Every page in order. `onPage` sees each page as it arrives, with `more`
   * set while later pages are still to come.
   */
  async all(
    options: {
      signal?: AbortSignal;
      onPage?: (sessions: Session[], more: boolean) => void;
    } = {},
  ): Promise<Session[]> {
    const sessions: Session[] = [];
    let cursor: string | undefined;
    do {
      options.signal?.throwIfAborted();
      const page = await this.list({
        cursor,
        limit: 100,
        signal: options.signal,
      });
      sessions.push(...page.sessions);
      cursor = page.nextCursor ?? undefined;
      options.onPage?.(page.sessions, Boolean(cursor));
    } while (cursor);
    return sessions;
  }

  get(sessionId: string): Promise<Session> {
    return this.json(
      "GET",
      `/v1/agent/sessions/${encodeURIComponent(sessionId)}`,
    );
  }

  update(
    sessionId: string,
    patch: { title?: string; archived?: boolean },
  ): Promise<Session> {
    return this.json(
      "PATCH",
      `/v1/agent/sessions/${encodeURIComponent(sessionId)}`,
      {
        headers: mutationHeaders(),
        body: patch,
      },
    );
  }

  async delete(sessionId: string): Promise<void> {
    await parseAgentResponse(
      await this.requestResponse(
        "DELETE",
        `/v1/agent/sessions/${encodeURIComponent(sessionId)}`,
        { headers: mutationHeaders() },
      ),
    );
  }

  private async json<T>(
    method: AomiHttpMethod,
    path: string,
    options?: AomiRequestOptions,
  ): Promise<T> {
    return parseAgentResponse<T>(
      await this.requestResponse(method, path, options),
    );
  }
}

function mutationHeaders(
  options: {
    idempotencyKey?: string;
    paymentSignature?: string;
  } = {},
): Record<string, string> {
  return {
    "idempotency-key": options.idempotencyKey ?? randomIdempotencyKey(),
    ...(options.paymentSignature
      ? { "payment-signature": options.paymentSignature }
      : {}),
  };
}

function threadHeaders(
  sessionId: string | null | undefined,
): Record<string, string> {
  return sessionId
    ? { "x-session-id": sessionId, "x-thread-id": sessionId }
    : {};
}

function randomIdempotencyKey(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `agent_${Date.now()}_${Math.random().toString(16).slice(2)}`
  );
}

async function parseAgentResponse<T>(response: Response): Promise<T> {
  if (response.ok) {
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }
  const body = (await response.json().catch(() => undefined)) as
    | ErrorBody
    | undefined;
  const error = apiErrorFields(body);
  const code = error.code ?? "agent_request_failed";
  // Prefer the server's human-readable message; fall back to the code.
  throw new AgentApiError(
    response.status,
    code,
    error.message?.trim() ? error.message : code.replaceAll("_", " "),
    isRetryableStatus(response.status),
    response.headers.get("x-request-id") ?? undefined,
    body?.error,
  );
}
