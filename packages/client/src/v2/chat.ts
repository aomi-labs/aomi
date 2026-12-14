import type {
  Event,
  EventPage,
  SessionAction,
  TurnState,
} from "../agent/types";
import { Build } from "./build";
import { RunResult } from "./result";
import { Transport, AomiError, type WriteOptions } from "./transport";
import type { Aomi } from "./index";

export type Checkpoint = { sessionId: string; turnId: string; cursor: string };
export type ChatOptions = WriteOptions & {
  sender?: string;
  agent?: string;
  packages?: string[];
  onEvent?: (event: Event) => void;
  onCheckpoint?: (checkpoint: Checkpoint) => void;
};
type Page = EventPage & { builds_error?: { code: string; message: string } };
export class ChatResult extends RunResult<string> {
  constructor(
    readonly session: Conversation,
    readonly checkpoint: Checkpoint,
    readonly state: TurnState,
    readonly reply: string,
    readonly actions: readonly SessionAction[],
    builds: Build[],
    warnings: string[],
  ) {
    super(reply, builds, warnings);
  }
  get sessionId() {
    return this.checkpoint.sessionId;
  }
  async respond(
    action: SessionAction,
    value: unknown,
    options: ChatOptions = {},
  ) {
    if (
      !this.actions.includes(action) ||
      action.request.type !== "user_input" ||
      action.state !== "pending"
    )
      throw new AomiError(
        "invalid_action",
        "Choose a pending user input from this turn",
      );
    return this.session.respond(this.checkpoint, action, value, options);
  }
  interrupt() {
    return this.session.interrupt(this.checkpoint.turnId);
  }
}

export class Conversation {
  #transport: Transport;
  #client: Aomi;
  #agent?: string;
  #id?: string;
  constructor(client: Aomi, transport: Transport, agent?: string, id?: string) {
    this.#client = client;
    this.#transport = transport;
    this.#agent = agent;
    this.#id = id;
  }
  get id() {
    return this.#id;
  }
  run<T = unknown>(input: Parameters<Aomi["run"]>[0]) {
    if (!this.#id || !this.#transport.authenticated || this.#transport.project)
      throw new AomiError(
        "account_required",
        "A session run requires a signed-in chat",
      );
    return this.#client.run<T>({
      ...input,
      session: this.#id,
      agent: input.agent ?? this.#agent,
    });
  }
  async interrupt(turnId: string) {
    if (!this.#id) throw new AomiError("session_required", "Missing session");
    const page = await this.#transport.portal.agent.interrupt(this.#id, turnId);
    return (
      page.terminal_turn?.state ??
      (page.stopped_turn_id === turnId ? "interrupted" : "pending")
    );
  }
  async respond(
    checkpoint: Checkpoint,
    action: SessionAction,
    value: unknown,
    options: ChatOptions,
  ) {
    if (
      !this.#id ||
      checkpoint.sessionId !== this.#id ||
      action.turn_id !== checkpoint.turnId ||
      action.request.type !== "user_input"
    )
      throw new AomiError("invalid_action", "Mismatched user input");
    await this.#transport.portal.agent.respondToAction(
      this.#id,
      action.id,
      action.revision,
      { status: "user_input", value },
      options.idempotencyKey,
    );
    return this.resume(checkpoint, options);
  }
  chat(message: string, options: ChatOptions = {}) {
    return this.#collect(this.stream(message, options));
  }
  resume(checkpoint: Checkpoint, options: ChatOptions = {}) {
    return this.#collect(this.#pages(undefined, options, checkpoint));
  }
  stream(message: string, options: ChatOptions = {}) {
    return this.#pages(message, options);
  }
  async #collect(stream: AsyncGenerator<Event, ChatResult>) {
    let next = await stream.next();
    while (!next.done) next = await stream.next();
    return next.value;
  }
  async *#pages(
    message: string | undefined,
    options: ChatOptions,
    checkpoint?: Checkpoint,
  ): AsyncGenerator<Event, ChatResult> {
    const signal = this.#transport.signal(options, 120000);
    signal.throwIfAborted();
    let active = checkpoint;
    if (!active) {
      if (!message?.trim()) throw new TypeError("Enter a chat message");
      const page = await this.#transport.portalJson<Page>(
        "POST",
        "/v1/agent/chat",
        {
          sessionId: this.#id,
          signal,
          headers: {
            "Idempotency-Key": options.idempotencyKey ?? crypto.randomUUID(),
          },
          body: {
            message,
            sessionId: this.#id,
            agent: options.agent ?? this.#agent,
            sender: options.sender,
            packages: options.packages,
          },
        },
      );
      if (
        !page.started_turn_id ||
        !page.session_id ||
        (this.#id && page.session_id !== this.#id)
      )
        throw new AomiError("invalid_turn", "Missing or mismatched chat turn");
      this.#agent = options.agent ?? this.#agent;
      // Completion Builds are attached by poll only. Replay the start page from the beginning.
      active = {
        sessionId: page.session_id,
        turnId: page.started_turn_id,
        cursor: "",
      };
    }
    if (
      !active.turnId ||
      !active.sessionId ||
      active.sessionId !== (this.#id ?? active.sessionId)
    )
      throw new AomiError("invalid_turn", "Mismatched chat session");
    this.#id = active.sessionId;
    options.onCheckpoint?.({ ...active });
    const seen = new Set<string>();
    const pending = new Map<string, SessionAction>();
    let state: TurnState = "processing",
      reply = "";
    let more = true;
    for (;;) {
      signal.throwIfAborted();
      const page: Page = await this.#transport.portalJson<Page>(
        "GET",
        "/v1/agent/chat/" + encodeURIComponent(active.sessionId),
        {
          sessionId: active.sessionId,
          query: { cursor: active.cursor || undefined, wait: more ? 0 : 15000 },
          signal,
        },
      );
      if (page.session_id !== active.sessionId)
        throw new AomiError("invalid_turn", "Mismatched chat page");
      for (const event of page.events) {
        if (event.turn_id !== active.turnId || seen.has(event.event_id))
          continue;
        seen.add(event.event_id);
        if (
          event.type === "message" &&
          event.sender === "agent" &&
          !event.tool_call_id
        )
          reply = event.content;
        if (event.type === "turn_state_changed") state = event.state;
        if (event.type === "action") {
          if (event.state === "pending") pending.set(event.id, event);
          else pending.delete(event.id);
        }
        options.onEvent?.(event);
        yield event;
      }
      active = { ...active, cursor: page.cursor };
      more = page.has_more;
      if (state !== "processing" && (state !== "awaiting_action" || !more)) {
        const builds =
          state === "complete"
            ? (page.builds ?? []).map(
                (b) => new Build(this.#transport, b, page.cap),
              )
            : [];
        return new ChatResult(
          this,
          active,
          state,
          reply,
          [...pending.values()],
          builds,
          page.builds_error ? [page.builds_error.code] : [],
        );
      }
      options.onCheckpoint?.({ ...active });
    }
  }
}
