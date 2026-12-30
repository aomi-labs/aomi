import type { ThreadId } from "./ids";
import type { Display, ErrorEvent, Event, Session } from "../agent/types";
import { AomiError } from "../api-error";
import type { AgentTransport } from "../agent/transport";
import type { AomiActiveWallet } from "../account/wallets";
import { isTerminalCommit } from "../commits";
import { stripCapabilityHints } from "../mentions";
import type { AgentRun, AgentRunOptions } from "./agent";
import type { CommitHandle } from "./commits";
import type { CodeMode, RunInput } from "./code-mode";
import { singleBuild, type Build } from "./purchase";
import { tracePart } from "../trace/items";

/** One tool call of a turn, as the wire reports it. */
export type ToolStep = {
  /** The tool call id. */
  id: string;
  name: string;
  args?: unknown;
  /** Parsed JSON when the tool answered JSON, its text otherwise. */
  result?: unknown;
  /** How a person sees the step (title, chips, status), as the host renders it. */
  display?: Display;
};

export type TurnResult = {
  /**
   * `completed`; `interrupted`; or `awaiting_approval`: the turn handed off
   * commits to sign or approve and waits for them (the agent picks up once
   * they settle). A failed turn rejects with an AomiError (`turn_failed`).
   */
  state: "completed" | "interrupted" | "awaiting_approval";
  /** The agent's last answer. */
  reply: string;
  /** What the turn left to sign or approve, one per operation. */
  commits: CommitHandle[];
  /** Staged, uncommitted operations only. */
  builds: readonly Build[];
  singleBuild(): Build;
  threadId: ThreadId;
  title?: string;
};

/** A thread as the thread list shows it. */
export type ThreadSummary = Session;

/**
 * One message and the agent's work on it. Await it for the reply and commits,
 * or iterate `steps()` while it runs. It settles when the turn ends or hands
 * off commits (`state: "awaiting_approval"`); `interrupt()` still stops a
 * handed-off turn on the backend.
 */
export class Turn implements PromiseLike<TurnResult> {
  private readonly result: Promise<TurnResult>;
  private generationDone = false;
  private handedOff?: string;
  /** Listen for pending user input and answer through the same Agent run. */
  readonly on: AgentRun["on"];
  readonly respond: AgentRun["respond"];
  readonly reject: AgentRun["reject"];

  constructor(
    private readonly run: AgentRun,
    open: (ref: string) => Promise<CommitHandle>,
    readonly thread: Thread,
    code?: CodeMode,
  ) {
    this.on = run.on.bind(run);
    this.respond = run.respond.bind(run);
    this.reject = run.reject.bind(run);
    this.result = run.result().then(async (done) => {
      const { turnId, turnState, events } = run.session.getSnapshot();
      if (turnState === "failed")
        throw new AomiError(
          "turn_failed",
          events.findLast(
            (event): event is ErrorEvent =>
              event.type === "error" && event.turn_id === turnId,
          )?.message ?? "The turn failed",
        );
      if (turnState === "awaiting_action") this.handedOff = turnId;
      const builds =
        code && turnState === "complete"
          ? code.fromPage(await run.session.completedBuilds())
          : [];
      return {
        state:
          turnState === "interrupted"
            ? "interrupted"
            : turnState === "awaiting_action"
              ? "awaiting_approval"
              : "completed",
        reply: done.reply,
        builds,
        singleBuild: () => singleBuild(builds),
        threadId: done.threadId,
        title: done.title,
        commits: await Promise.all(
          done.commits
            .filter((view) => !isTerminalCommit(view) && !view.batch?.index)
            .map((view) => open(view.commit_id)),
        ),
      };
    });
    const finish = () => {
      this.generationDone = true;
    };
    // The session closes before Build recovery and commit hydration finish.
    run.result().then(finish, finish);
    void this.result.catch(() => undefined);
  }

  then<TResult1 = TurnResult, TResult2 = never>(
    onfulfilled?:
      | ((value: TurnResult) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.result.then(onfulfilled, onrejected);
  }

  /** The live ledger and input actions for interactive clients. */
  get session() {
    return this.run.session;
  }

  /** Stop the turn, also one that handed off commits and waits for them. */
  async interrupt(): Promise<void> {
    if (!this.generationDone) return this.run.interrupt();
    const { client, sessionId } = this.run.session;
    if (this.handedOff) await client.agent.interrupt(sessionId, this.handedOff);
  }

  /** Each tool call once it has a result, in order. */
  async *steps(): AsyncIterable<ToolStep> {
    const session = this.run.session;
    let wake = () => {};
    const off = session.subscribe(() => wake());
    this.run.result().then(
      () => wake(),
      () => wake(),
    );
    // Every turn id this run has been on.
    const turns = new Set<string>();
    let yielded = 0;
    try {
      for (;;) {
        const changed = new Promise<void>((resolve) => {
          wake = resolve;
        });
        const over = this.generationDone;
        const snapshot = session.getSnapshot();
        if (snapshot.turnId) turns.add(snapshot.turnId);
        for (const step of toolSteps(snapshot.events, turns, over).slice(
          yielded,
        )) {
          yield step;
          yielded += 1;
        }
        if (over) return;
        await changed;
      }
    } finally {
      off();
    }
  }
}

/** One past turn: your message, the agent's tool calls and what it said. */
export type ThreadHistoryTurn = {
  /** Ordered activity, when requested for interactive replay. */
  events?: readonly Event[];
  text: string;
  steps: ToolStep[];
  replies: string[];
  /** How long the agent worked on it, not counting waits for approval. */
  seconds: number;
};

/** What a thread said so far, and the wallet it trades with per family. */
export type ThreadHistory = {
  messages: { sender: "user" | "agent"; text: string }[];
  turns: ThreadHistoryTurn[];
  activeWallet: AomiActiveWallet;
};

/** Never let a call override the wallet bound by withWallet(). */
export function pinWallet<
  T extends { agentWalletId?: string; sender?: string },
>(options: T, id?: string): T {
  if (!id) return options;
  if (
    options.sender !== undefined ||
    (options.agentWalletId !== undefined && options.agentWalletId !== id)
  )
    throw new AomiError("wallet_mismatch");
  return { ...options, agentWalletId: id };
}

/** A conversation with the agent. */
export class Thread {
  constructor(
    readonly id: ThreadId,
    private readonly start: (
      text: string,
      threadId: string,
      options?: Omit<AgentRunOptions, "sessionId">,
    ) => AgentRun,
    private readonly open: (ref: string) => Promise<CommitHandle>,
    private readonly agent: AgentTransport,
    private readonly code?: CodeMode,
    private readonly agentWalletId?: string,
  ) {}

  /** Run a program in this thread, retaining its agent and wallet selection. */
  run<T = unknown>(input: RunInput) {
    if (!this.code) throw new AomiError("code_mode_unavailable");
    if (input.session !== undefined && input.session !== this.id)
      throw new AomiError("thread_mismatch");
    return this.code.run<T>({
      ...pinWallet(input, this.agentWalletId),
      session: this.id,
    });
  }

  /** Send `text`; `options` pick the agent, model and wallet state for this turn. */
  send(text: string, options?: Omit<AgentRunOptions, "sessionId">): Turn {
    return new Turn(
      this.start(text, this.id, pinWallet(options ?? {}, this.agentWalletId)),
      this.open,
      this,
      this.code,
    );
  }

  rename(title: string): Promise<ThreadSummary> {
    return this.agent.sessions.update(this.id, { title });
  }

  /** The latest page of the conversation: what was said, turn by turn with its tool calls. */
  async history(options?: { includeEvents?: boolean }): Promise<ThreadHistory> {
    const page = await this.agent.poll(this.id);
    const said = (event: Event) =>
      event.type === "message" &&
      (event.sender === "user" || event.sender === "agent") &&
      !event.tool_call_id &&
      event.content.trim()
        ? {
            sender: event.sender,
            // "@" mentions ride on the message as a model-only hint.
            text:
              event.sender === "user"
                ? stripCapabilityHints(event.content)
                : event.content,
          }
        : undefined;
    const messages = page.events.flatMap((event) => said(event) ?? []);
    // A turn runs from one of your messages to the next.
    const starts = page.events.flatMap((event, at) =>
      event.type === "message" && event.sender === "user" ? [at] : [],
    );
    const turns = starts.map((start, index) => {
      const events = page.events.slice(start, starts[index + 1]);
      const own = events.filter(
        (event) => event.turn_id && event.turn_id === events[0]!.turn_id,
      );
      const steps = toolSteps(events, new Set(), true);
      return {
        text: stripCapabilityHints(
          (events[0] as Event & { content: string }).content,
        ),
        steps,
        ...(options?.includeEvents ? { events } : {}),
        replies: events.slice(1).flatMap((event) => {
          const message = said(event);
          return message?.sender === "agent" ? [message.text] : [];
        }),
        seconds: span(own.length ? own : events),
      };
    });
    return { messages, turns, activeWallet: page.active_wallet ?? {} };
  }
}

/**
 * A turn's finished tool calls in order, from its start on (callback turns
 * that continue it included), merging inline results, typed
 * completions and the arguments the model sent, by call id. Until `over`,
 * the newest call waits for a later event, in case its arguments trail.
 */
function toolSteps(
  events: readonly Event[],
  turns: ReadonlySet<string>,
  over: boolean,
): ToolStep[] {
  const steps = new Map<string, ToolStep & { at: number }>();
  const args = new Map<string, unknown>();
  // From this run's user message (history may precede it), else from the
  // first event of a turn it has been on.
  const user = events.findLastIndex(
    (event) => event.type === "message" && event.sender === "user",
  );
  const first =
    user >= 0
      ? user
      : events.findIndex((event) => event.turn_id && turns.has(event.turn_id));
  events.forEach((event, at) => {
    if (first < 0 || at < first) return;
    if (event.type === "message" && event.tool_call_id)
      if (event.tool_arguments !== undefined)
        args.set(event.tool_call_id, event.tool_arguments);
    let step: ToolStep | undefined;
    if (event.type === "tool_complete" && event.tool_name !== "task") {
      step = {
        id: event.call_id ?? event.id,
        name: event.tool_name,
        result: event.result,
        ...(event.display && { display: event.display }),
      };
    } else if (event.type === "message" && Array.isArray(event.tool_result)) {
      const [topic, payload] = event.tool_result;
      step = {
        id: event.tool_call_id ?? `inline:${event.event_id}`,
        name: event.tool_name || topic,
        result: parsed(payload),
        ...(event.display && { display: event.display }),
      };
    } else if (
      event.type === "task_activity" &&
      event.kind === "code" &&
      event.ok !== undefined
    ) {
      // The tools a script called, before the script itself.
      const part = tracePart(event)?.part;
      if (part?.type === "tool-call")
        step = {
          id: part.toolCallId,
          name: part.toolName,
          ...(part.result !== undefined && { result: part.result }),
          ...(part.display && { display: part.display }),
        };
    }
    if (step) steps.set(step.id, { ...steps.get(step.id), ...step, at });
  });
  const last = events.length - 1;
  const done: ToolStep[] = [];
  for (const { at, ...step } of steps.values()) {
    if (!over && at >= last) break;
    done.push(args.has(step.id) ? { ...step, args: args.get(step.id) } : step);
  }
  return done;
}

/** Seconds from the first event to the last. */
const span = (events: readonly Event[]) =>
  events.length ? events.at(-1)!.occurred_at - events[0]!.occurred_at : 0;

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
