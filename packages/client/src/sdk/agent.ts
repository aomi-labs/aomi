import type { ThreadId } from "./ids";
import type {
  Action,
  ActionResult,
  SessionAction,
  UserInputAction,
} from "../agent/types";
import type { ActionCapabilities } from "../actions";
import type { AomiClient } from "../client";
import { AomiError } from "../api-error";
import type { CodeMode } from "./code-mode";
import {
  isTerminalCommit,
  type CommitCapabilities,
  type CommitView,
} from "../commits";
import {
  agentWalletKeys,
  type AomiAgentWallet,
} from "../account/agent-wallets";
import { TypedEventEmitter } from "../event";
import { ClientSession, TERMINAL_EVENT_DRAIN_MS } from "../session";
import type { SendOptions, SendResult, SessionOptions } from "../session/types";
import type { UserState as UserStateShape } from "../user-state";
import { AomiCommits } from "./commits";
import { Thread, type ThreadSummary } from "./thread";

export interface AgentRunOptions extends Omit<
  SessionOptions,
  "userState" | "sessionId"
> {
  packages?: SendOptions["packages"];
  sessionId?: string;
  userState?: UserStateShape;
}

export interface AgentRunResult extends SendResult {
  sessionId: string;
  /** Same as `sessionId`. */
  threadId: string;
  /** The agent's last answer. */
  reply: string;
  actions: readonly Action[];
  commits: readonly CommitView[];
}

export interface AgentRunEventMap extends Record<string, unknown> {
  action: Action;
  userInput: UserInputAction;
  commit: CommitView;
  completed: AgentRunResult;
  error: { error: unknown };
}

/** One stateful Agent turn. It is both event-driven and Promise-like. */
export class AgentRun
  extends TypedEventEmitter<AgentRunEventMap>
  implements PromiseLike<AgentRunResult>
{
  readonly session: ClientSession;
  private readonly completion: Promise<AgentRunResult>;
  constructor(
    client: AomiClient,
    prompt: string,
    actions: ActionCapabilities,
    options: AgentRunOptions = {},
  ) {
    super();
    const userState = options.userState;
    this.session = new ClientSession(client, {
      ...options,
      actions,
      getUserState: () => userState,
    });
    const revisions = new Map<string, number>();
    const commitVersions = new Map<string, number>();
    let reportedError: unknown;
    const unsubscribe = this.session.subscribe(() => {
      const snapshot = this.session.getSnapshot();
      for (const action of this.session.actions.includingUserInput()) {
        if ((revisions.get(action.id) ?? -1) >= action.revision) continue;
        revisions.set(action.id, action.revision);
        const { request } = action;
        if (request.type === "user_input")
          this.emit("userInput", { ...action, request });
        else this.emit("action", { ...action, request });
      }
      for (const commit of snapshot.commits) {
        if ((commitVersions.get(commit.commit_id) ?? -1) >= commit.version)
          continue;
        commitVersions.set(commit.commit_id, commit.version);
        this.emit("commit", commit);
      }
      if (snapshot.error !== undefined && snapshot.error !== reportedError) {
        reportedError = snapshot.error;
        this.emit("error", { error: snapshot.error });
      }
    });
    this.completion = Promise.resolve()
      .then(() => this.sendUntilCompletionOrCommit(prompt, options.packages))
      .then((result) => {
        const completed = {
          ...result,
          sessionId: this.session.sessionId,
          threadId: this.session.sessionId,
          reply:
            result.messages.findLast(
              (message) =>
                message.sender === "agent" &&
                !message.tool_result &&
                message.content.trim(),
            )?.content ?? "",
          actions: this.session.actions.all(),
          commits: this.session.commits.all(),
        };
        this.emit("completed", completed);
        unsubscribe();
        this.session.close();
        return completed;
      })
      .catch((error: unknown) => {
        this.emit("error", { error });
        unsubscribe();
        this.session.close();
        throw error;
      });
    void this.completion.catch(() => undefined);
  }

  result(): Promise<AgentRunResult> {
    return this.completion;
  }

  private async sendUntilCompletionOrCommit(
    prompt: string,
    packages: SendOptions["packages"],
  ): Promise<SendResult> {
    const signal = this.session.signal;
    signal?.throwIfAborted();
    const abort = () => this.session.close();
    signal?.addEventListener("abort", abort, { once: true });
    let unsubscribe: () => void = () => undefined;
    let stalled: ReturnType<typeof setTimeout> | undefined;
    let known = -1;
    const handoff = new Promise<SendResult>((resolve, reject) => {
      const check = () => {
        const snapshot = this.session.getSnapshot();
        if (
          snapshot.turnState !== "awaiting_action" ||
          this.session.actions.isBlocking() ||
          !snapshot.commits.some((commit) => !isTerminalCommit(commit))
        ) {
          clearTimeout(stalled);
          known = -1;
          return;
        }
        // Commits of a later page belong to the hand-off too. Wait for them
        // while pages bring anything new, then fail rather than leave some out.
        if (this.session.hasMore) {
          const size = snapshot.events.length + snapshot.commits.length;
          if (size === known) return;
          known = size;
          clearTimeout(stalled);
          stalled = setTimeout(
            () =>
              reject(
                new AomiError(
                  "commits_incomplete",
                  "The turn waits for signatures, but not all its commits could be read. Open the thread again instead of sending the message again.",
                ),
              ),
            TERMINAL_EVENT_DRAIN_MS,
          );
          return;
        }
        resolve({ messages: snapshot.messages, title: snapshot.title });
      };
      unsubscribe = this.session.subscribe(check);
      check();
    });
    try {
      const result = await Promise.race([
        this.session.send(prompt, { packages }),
        handoff,
      ]);
      signal?.throwIfAborted();
      return result;
    } finally {
      signal?.removeEventListener("abort", abort);
      clearTimeout(stalled);
      unsubscribe();
    }
  }

  then<TResult1 = AgentRunResult, TResult2 = never>(
    onfulfilled?:
      | ((value: AgentRunResult) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.completion.then(onfulfilled, onrejected);
  }

  interrupt(): Promise<void> {
    return this.session.interrupt();
  }

  respond(actionId: string, result: ActionResult): Promise<SessionAction> {
    return this.session.actions.submitResult(actionId, result);
  }

  reject(actionId: string, reason?: string): Promise<SessionAction> {
    return this.session.actions.reject(actionId, reason);
  }
}

export class AomiAgent {
  /** The account's threads, newest first. */
  readonly threads: {
    list(options?: {
      cursor?: string;
      limit?: number;
      signal?: AbortSignal;
    }): Promise<{ threads: ThreadSummary[]; nextCursor?: string }>;
  };

  constructor(
    readonly raw: AomiClient["agent"],
    private readonly client: AomiClient,
    private readonly actions: ActionCapabilities = {},
    private readonly defaultUserState: () => UserStateShape | undefined = () =>
      undefined,
    private readonly commits: CommitCapabilities = {},
    private readonly code?: CodeMode,
  ) {
    this.threads = {
      list: async (options) => {
        const page = await raw.sessions.list(options);
        return {
          threads: page.sessions,
          nextCursor: page.nextCursor ?? undefined,
        };
      },
    };
  }

  /**
   * A new thread, or the thread `id` to continue. With `wallet`, a new thread
   * starts on that agent wallet's keys and keeps them; a thread already on
   * another wallet keeps its own until `aomi.account.wallets.use()`.
   */
  thread(
    id: ThreadId = crypto.randomUUID(),
    options: { wallet?: AomiAgentWallet; agentWalletId?: string } = {},
  ): Thread {
    const commits = new AomiCommits(this.client, this.commits);
    const pick = options.wallet && agentWalletKeys(options.wallet);
    const { agentWalletId } = options;
    return new Thread(
      id,
      (text, threadId, runOptions) =>
        this.run(text, {
          ...runOptions,
          sessionId: threadId,
          ...(pick && {
            userState: {
              ...(runOptions?.userState ?? this.defaultUserState()),
              wallet_pick: pick,
            },
          }),
        }),
      (ref) => commits.get(ref),
      this.raw,
      this.code,
      agentWalletId,
    );
  }

  run(prompt: string, options?: AgentRunOptions): AgentRun {
    const normalized = prompt.trim();
    if (!normalized) throw new TypeError("prompt is required");
    if (
      options?.agentWalletId &&
      (options.sender !== undefined ||
        options.userState?.wallet_pick ||
        options.userState?.evm?.address ||
        options.userState?.svm?.address)
    )
      throw new AomiError(
        "wallet_mismatch",
        "A pinned wallet cannot take a sender override",
      );
    return new AgentRun(
      this.client,
      normalized,
      options?.actions ?? this.actions,
      {
        ...options,
        userState:
          options?.userState ??
          (options?.agentWalletId || options?.sender
            ? undefined
            : this.defaultUserState()),
        commits: options?.commits ?? this.commits,
      },
    );
  }

  /** Rehydrate an existing Agent thread; the caller owns the returned session. */
  async openSession(
    sessionId: string,
    options: Omit<AgentRunOptions, "sessionId"> = {},
  ): Promise<ClientSession> {
    if (!sessionId.trim()) throw new TypeError("sessionId is required");
    const userState = options.userState ?? this.defaultUserState();
    const session = new ClientSession(this.client, {
      ...options,
      sessionId,
      actions: options.actions ?? this.actions,
      commits: options.commits ?? this.commits,
      getUserState: () => userState,
    });
    try {
      // A caller reads the session's commits once: bring them all.
      await session.fetchCurrentState({ all: true });
      return session;
    } catch (error) {
      session.close();
      throw error;
    }
  }
}
