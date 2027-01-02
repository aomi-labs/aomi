import { describe, expect, it, vi } from "vitest";

import { Aomi, AgentRun } from "./";
import type { Action, CommitView, EventPage, UserInputAction } from "./";

const occurredAt = Date.parse("2026-08-25T00:00:00Z");

function evmAction(overrides: Partial<Action> = {}): Action {
  return {
    type: "action",
    event_id: "event-action-1",
    sequence: 2,
    turn_id: "turn-1",
    occurred_at: occurredAt,
    id: "action-1",
    revision: 1,
    state: "completed",
    request: {
      type: "execute_evm",
      transactions: [
        {
          chain_id: 8453,
          from: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          to: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          value: "0",
          data: "0x1234",
          label: "Supply",
          kind: "supply",
        },
      ],
    },
    result: {
      status: "submitted",
      legs: [
        { id: "leg_1", status: "submitted", transactionId: "0xsubmitted" },
      ],
    },
    created_at: occurredAt,
    expires_at: null,
    ...overrides,
  };
}

function page(
  sessionId: string,
  events: EventPage["events"],
  cursor = `cursor-${events.at(-1)?.sequence ?? 0}`,
): EventPage {
  return { session_id: sessionId, cursor, events, has_more: false };
}

function pendingCommit(version = 1): CommitView {
  return {
    version,
    commit_id: "commit-1",
    thread_id: "agent-commit",
    stage_id: "evm:1",
    chain_family: "evm",
    chain_ref: "8453",
    signer: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    broadcaster: "wallet",
    state: "needs_signature",
    transaction_id: null,
    failure_code: null,
    batch: null,
    review: null,
    wallet_attempt: null,
    action: {
      kind: "sign",
      payload: {
        kind: "evm_transaction",
        chain_id: 8453,
        signer: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        nonce: 2,
        transaction: {
          to: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          value: "0",
          data: "0x",
          gas_limit: 21_000,
          max_fee_per_gas: "2",
          max_priority_fee_per_gas: "1",
        },
      },
    },
  };
}

describe("high-level Aomi Agent", () => {
  it.each(["initial", "streamed"] as const)(
    "returns a %s Commit handoff without waiting for a legacy Action",
    async (arrival) => {
      const commit = pendingCommit();
      const handoffPage: EventPage = {
        ...page(commit.thread_id, [
          {
            type: "turn_state_changed",
            event_id: "event-awaiting-commit",
            sequence: 2,
            turn_id: "turn-commit",
            occurred_at: occurredAt,
            state: "awaiting_action",
          },
        ]),
        commits: [commit],
      };
      const fetch = vi.fn(async (url: string) => {
        if (url.includes("/stream")) {
          return new Response(
            `event: page\ndata: ${JSON.stringify(handoffPage)}\n\n`,
            { headers: { "content-type": "text/event-stream" } },
          );
        }
        if (arrival === "initial") return Response.json(handoffPage);
        return Response.json({
          ...page(commit.thread_id, [
            {
              type: "turn_state_changed",
              event_id: "event-processing-commit",
              sequence: 1,
              turn_id: "turn-commit",
              occurred_at: occurredAt,
              state: "processing",
            },
          ]),
          has_more: true,
        });
      });
      const aomi = new Aomi({
        baseUrl: "https://api.example",
        fetch: fetch as typeof globalThis.fetch,
        guest: false,
      });

      const result = await aomi.agent.run("Prepare transfer", {
        sessionId: commit.thread_id,
      });

      expect(result.commits).toEqual([commit]);
      expect(result.actions).toEqual([]);
      if (arrival === "streamed") {
        expect(fetch.mock.calls.some(([url]) => url.includes("/stream"))).toBe(
          true,
        );
      }
    },
  );

  it("hands off every waiting commit when they come over several pages", async () => {
    const [first, later] = ["commit-1", "commit-2"].map((commit_id) => ({
      ...pendingCommit(),
      commit_id,
    }));
    const start: EventPage = {
      ...page("agent-commit", [
        {
          type: "turn_state_changed",
          event_id: "event-awaiting-commit",
          sequence: 2,
          turn_id: "turn-commit",
          occurred_at: occurredAt,
          state: "awaiting_action",
        },
      ]),
      commits: [first],
      has_more: true,
    };
    const rest = { ...page("agent-commit", [], "cursor-2b"), commits: [later] };
    const fetch = vi.fn(async (url: string) =>
      url.includes("/stream")
        ? new Response(`event: page\ndata: ${JSON.stringify(rest)}\n\n`, {
            headers: { "content-type": "text/event-stream" },
          })
        : Response.json(start),
    );
    const aomi = new Aomi({
      baseUrl: "https://api.example",
      fetch: fetch as typeof globalThis.fetch,
      guest: false,
    });

    const result = await aomi.agent.run("Prepare transfers", {
      sessionId: "agent-commit",
    });

    expect(result.commits).toEqual([first, later]);
  });

  it.each(["unavailable", "endless"] as const)(
    "fails a hand-off whose later pages are %s, naming no partial list",
    async (pages) => {
      vi.useFakeTimers();
      try {
        const start: EventPage = {
          ...page("agent-commit", [
            {
              type: "turn_state_changed",
              event_id: "event-awaiting-commit",
              sequence: 2,
              turn_id: "turn-commit",
              occurred_at: occurredAt,
              state: "awaiting_action",
            },
          ]),
          commits: [pendingCommit()],
          has_more: true,
        };
        let reads = 0;
        const fetch = vi.fn(async (url: string) => {
          if (!url.includes("/stream")) return Response.json(start);
          reads += 1;
          if (pages === "unavailable")
            return Response.json({ error: "unavailable" }, { status: 503 });
          // The cursor moves on, but nothing new ever comes.
          await new Promise((resolve) => setTimeout(resolve, 1_000));
          const next = { ...start, events: [], cursor: `cursor-${reads}` };
          return new Response(
            `event: page\ndata: ${JSON.stringify(next)}\n\n`,
            { headers: { "content-type": "text/event-stream" } },
          );
        });
        const aomi = new Aomi({
          baseUrl: "https://api.example",
          fetch: fetch as typeof globalThis.fetch,
          guest: false,
        });
        const run = aomi.agent.run("Prepare transfers", {
          sessionId: "agent-commit",
        });
        const failed = expect(run.result()).rejects.toMatchObject({
          code: "commits_incomplete",
        });
        await vi.advanceTimersByTimeAsync(61_000);
        await failed;
        expect(reads).toBeGreaterThan(1);
        const before = reads;
        await vi.advanceTimersByTimeAsync(30_000);
        expect(reads).toBe(before);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("stops opening a session when it is aborted between pages", async () => {
    const aomi = new Aomi({ baseUrl: "https://api.example", guest: false });
    const abort = new AbortController();
    let reads = 0;
    const poll = vi
      .spyOn(aomi.raw.agent, "poll")
      .mockImplementation(async () => {
        reads += 1;
        if (reads === 2) abort.abort();
        return {
          ...page("agent-commit", [], `cursor-${reads}`),
          has_more: reads < 40,
        };
      });

    await expect(
      aomi.agent.openSession("agent-commit", { signal: abort.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(reads).toBe(2);
    expect(poll.mock.calls[1]![1]!.signal).toBe(abort.signal);
  });

  it("emits the latest commit view, returns it, and wires wallet signing", async () => {
    const commit = pendingCommit();
    const fetch = vi.fn().mockResolvedValue(
      Response.json({
        ...page("agent-commit", [
          {
            type: "message",
            event_id: "event-message-commit",
            sequence: 1,
            turn_id: "turn-1",
            occurred_at: occurredAt,
            sender: "agent",
            content: "Review the transaction",
            is_streaming: false,
          },
          {
            type: "turn_state_changed",
            event_id: "event-turn-commit",
            sequence: 2,
            turn_id: "turn-1",
            occurred_at: occurredAt,
            state: "complete",
          },
        ]),
        commits: [commit, { ...commit, version: 2 }],
      }),
    );
    const aomi = new Aomi({
      baseUrl: "https://api.example",
      fetch,
      guest: false,
      signer: {
        evm: {
          address: commit.signer,
          signTransaction: vi.fn(),
        },
      },
    });
    const run = aomi.agent.run("Prepare transfer", {
      sessionId: commit.thread_id,
    });
    const observed: number[] = [];
    const executable: boolean[] = [];
    run.on("commit", (view) => {
      observed.push(view.version);
      executable.push(run.session.commits.canExecute(view));
    });

    const result = await run;

    expect(observed).toEqual([2]);
    expect(executable).toEqual([true]);
    expect(result.commits).toEqual([{ ...commit, version: 2 }]);
  });

  it("opens a previously completed session with durable commits for explicit close", async () => {
    const commit = pendingCommit();
    const aomi = new Aomi({
      baseUrl: "https://api.example",
      guest: false,
      signer: {
        evm: { address: commit.signer, signTransaction: vi.fn() },
      },
    });
    const poll = vi.spyOn(aomi.raw.agent, "poll").mockResolvedValue({
      ...page(commit.thread_id, []),
      commits: [commit],
    });

    const session = await aomi.agent.openSession(commit.thread_id);

    expect(poll).toHaveBeenCalledWith(commit.thread_id, { cursor: undefined });
    expect(session.commits.all()).toEqual([commit]);
    expect(session.commits.canExecute(commit)).toBe(true);
    session.close();
  });

  it("is awaitable and exposes canonical Action and completion events", async () => {
    const completeAction = evmAction({ sequence: 3 });
    const input = {
      ...completeAction,
      id: "input",
      event_id: "input-1",
      sequence: 1,
      request: {
        type: "user_input",
        kind: "options",
        call_id: "picker",
        prompt: "Network?",
        options: [{ id: "base", label: "Base" }],
      },
      result: { status: "user_input", value: { selected: "base" } },
    } satisfies UserInputAction;
    const fetch = vi.fn().mockResolvedValue(
      Response.json(
        page("agent-1", [
          input,
          {
            type: "message",
            event_id: "event-message-1",
            sequence: 2,
            turn_id: "turn-1",
            occurred_at: occurredAt,
            sender: "agent",
            content: "Done",
            is_streaming: false,
          },
          completeAction,
          {
            type: "title_changed",
            event_id: "event-title-1",
            sequence: 4,
            turn_id: "turn-1",
            occurred_at: occurredAt,
            title: "Aave supply",
          },
          {
            type: "turn_state_changed",
            event_id: "event-turn-1",
            sequence: 5,
            turn_id: "turn-1",
            occurred_at: occurredAt,
            state: "complete",
          },
        ]),
      ),
    );
    const aomi = new Aomi({
      baseUrl: "https://api.example",
      fetch,
      guest: false,
    });

    const run = aomi.agent.run("Supply 100 USDC to Aave", {
      sessionId: "agent-1",
      userState: {
        connection: { is_connected: true },
        evm: {
          address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          chain_id: 8453,
        },
      },
    });
    const actions = vi.fn();
    const completed = vi.fn();
    const inputs = vi.fn();
    run.on("userInput", inputs);
    run.on("action", actions);
    run.on("completed", completed);

    const result = await run;

    expect(run).toBeInstanceOf(AgentRun);
    expect(result).toMatchObject({
      sessionId: "agent-1",
      title: "Aave supply",
      actions: [{ id: "action-1", state: "completed", revision: 1 }],
    });
    expect(inputs).toHaveBeenCalledWith(input);
    expect(actions).toHaveBeenCalledTimes(1);
    expect(actions).toHaveBeenCalledWith(completeAction);
    expect(completed).toHaveBeenCalledWith(result);
    expect(JSON.parse(fetch.mock.calls[0][1].body as string)).toMatchObject({
      sessionId: "agent-1",
      message: "Supply 100 USDC to Aave",
      userState: {
        connection: { is_connected: true },
        evm: {
          address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          chain_id: 8453,
        },
      },
    });
    expect(
      JSON.parse(fetch.mock.calls[0][1].body as string),
    ).not.toHaveProperty("mode");
  });

  it("executes a pending Action explicitly through the session handler", async () => {
    const pending = evmAction({
      id: "wallet-action",
      event_id: "event-action-pending",
      revision: 3,
      state: "pending",
      result: null,
    });
    const submitted = evmAction({
      ...pending,
      event_id: "event-action-submitted",
      sequence: 4,
      revision: 4,
      state: "submitted",
      result: {
        status: "submitted",
        legs: [
          { id: "leg_1", status: "submitted", transactionId: "0xagenttx" },
        ],
      },
    });
    const sendCalls = vi.fn().mockResolvedValue({ hashes: ["0xagenttx"] });
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/v1/agent/chat") && init?.method === "POST") {
        return Response.json(
          page("agent-wallet", [
            {
              type: "turn_state_changed",
              event_id: "event-processing",
              sequence: 1,
              turn_id: "turn-1",
              occurred_at: occurredAt,
              state: "processing",
            },
            pending,
            {
              type: "turn_state_changed",
              event_id: "event-awaiting",
              sequence: 3,
              turn_id: "turn-1",
              occurred_at: occurredAt,
              state: "awaiting_action",
            },
          ]),
        );
      }
      if (url.includes("/actions/wallet-action/result")) {
        return Response.json({ action: submitted });
      }
      if (url.includes("/v1/agent/chat/agent-wallet")) {
        const result = page("agent-wallet", [
          {
            type: "message",
            event_id: "event-message-complete",
            sequence: 5,
            turn_id: "turn-1",
            occurred_at: occurredAt,
            sender: "agent",
            content: "Executed",
            is_streaming: false,
          },
          {
            type: "turn_state_changed",
            event_id: "event-complete",
            sequence: 6,
            turn_id: "turn-1",
            occurred_at: occurredAt,
            state: "complete",
          },
          {
            type: "title_changed",
            event_id: "event-title",
            sequence: 7,
            turn_id: "turn-1",
            occurred_at: occurredAt,
            title: "Execute action",
          },
        ]);
        return url.includes("/stream")
          ? new Response(`event: page\ndata: ${JSON.stringify(result)}\n\n`, {
              headers: { "content-type": "text/event-stream" },
            })
          : Response.json(result);
      }
      throw new Error(`Unexpected request ${url}`);
    });
    const wallets = {
      evm: {
        address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        chainId: 8453,
        sendCalls,
      },
    };
    const aomi = new Aomi({
      baseUrl: "https://api.example",
      fetch: fetch as typeof globalThis.fetch,
      guest: false,
      signer: wallets,
    });
    expect(aomi.wallet).toBe(wallets);
    const run = aomi.agent.run("Execute", {
      sessionId: "agent-wallet",
    });
    const actions = vi.fn();
    run.on("action", (action) => {
      actions(action);
      if (action.state === "pending") {
        void run.session.actions.execute(action.id);
      }
    });

    const result = await run.result();

    expect(result.sessionId).toBe("agent-wallet");
    expect(actions).toHaveBeenCalledWith(pending);
    expect(actions).toHaveBeenCalledWith(submitted);
    expect(sendCalls).toHaveBeenCalledWith({
      chainId: 8453,
      calls: [
        {
          to: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
          value: "0",
          data: "0x1234",
        },
      ],
    });
    const resolution = fetch.mock.calls.find(([url]) =>
      url.includes("/actions/wallet-action/result"),
    );
    expect(JSON.parse(resolution?.[1]?.body as string)).toEqual({
      revision: 3,
      result: {
        status: "submitted",
        legs: [
          {
            id: "leg_1",
            status: "submitted",
            transactionId: "0xagenttx",
          },
        ],
      },
    });
    const start = JSON.parse(fetch.mock.calls[0]?.[1]?.body as string);
    expect(start.userState).toEqual({
      connection: { is_connected: true },
      evm: {
        address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        chain_id: 8453,
      },
    });
  });
});
