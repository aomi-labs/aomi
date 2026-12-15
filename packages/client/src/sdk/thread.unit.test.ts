import { describe, expect, it, vi } from "vitest";

import { Aomi } from "./aomi";
import { bearer } from "./auth";
import type { CommitView, EventPage } from "../";
import { isAomiError } from "../api-error";

const at = Date.parse("2026-10-28T00:00:00Z");
const signer = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const meta = (sequence: number, turn = "turn-1") => ({
  event_id: `event-${sequence}`,
  sequence,
  turn_id: turn,
  occurred_at: at,
});

const commit = (id: string, extra: Partial<CommitView> = {}): CommitView => ({
  version: 1,
  commit_id: id,
  thread_id: "thread-1",
  stage_id: `evm:${id}`,
  chain_family: "evm",
  chain_ref: "8453",
  signer,
  broadcaster: "hosted",
  state: "needs_signature",
  transaction_id: null,
  failure_code: null,
  batch: null,
  review: null,
  wallet_attempt: null,
  action: null,
  ...extra,
});

/** One finished turn: an earlier turn's tool, two tools of this one (an
 * inline result and a typed completion), the answer, two commits. */
function finishedTurn(): EventPage {
  return {
    session_id: "thread-1",
    cursor: "c-6",
    has_more: false,
    started_turn_id: "turn-1",
    events: [
      {
        ...meta(1, "turn-0"),
        type: "tool_complete",
        id: "old",
        tool_name: "get_balance",
        result: {},
      },
      {
        ...meta(2),
        type: "message",
        sender: "agent",
        content: "",
        tool_call_id: "call-1",
        tool_name: "get_balance",
        tool_arguments: { chain_id: 8453 },
        tool_result: ["get_balance", '{"eth":"2.41"}'],
      },
      {
        ...meta(3),
        type: "tool_complete",
        id: "tool-2",
        call_id: "call-2",
        tool_name: "evm_commit_txs",
        result: { status: "pending_approval" },
      },
      {
        ...meta(4),
        type: "message",
        sender: "agent",
        content: "Swap is ready.",
        is_streaming: false,
      },
      { ...meta(5), type: "turn_state_changed", state: "complete" },
    ],
    commits: [
      commit("c-sign"),
      commit("c-done", { state: "confirmed" }),
      commit("c-park", { state: "awaiting_approval" }),
    ],
  } as EventPage;
}

function backend(turn: EventPage = finishedTurn()) {
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    if (method === "POST" && url.pathname === "/v1/agent/chat")
      return Response.json(turn);
    if (url.pathname.endsWith("/interrupt") || url.pathname.endsWith("/stream"))
      return Response.json({ ...turn, events: [] });
    if (url.pathname === `/v1/agent/chat/${turn.session_id}`)
      return Response.json({ ...turn, events: [] });
    const ref = url.pathname.match(/^\/v1\/commits\/(.+)$/)?.[1];
    if (ref)
      return Response.json({
        ...finishedTurn().commits!.find((view) => view.commit_id === ref),
        sign_url: `https://chat.example/sign/${ref}`,
      });
    if (url.pathname === "/v1/agent/sessions")
      return Response.json({
        sessions: [
          {
            id: "thread-1",
            title: "Base swaps",
            updatedAt: at,
            archived: false,
          },
        ],
        nextCursor: null,
      });
    if (method === "PATCH" && url.pathname === "/v1/agent/sessions/thread-1")
      return Response.json({
        id: "thread-1",
        title: JSON.parse(String(init?.body)).title,
        updatedAt: at,
        archived: false,
      });
    return Response.json({ error: "unexpected" }, { status: 500 });
  });
  return {
    fetch,
    aomi: new Aomi({ baseUrl: "https://chat.example", guest: false, fetch }),
  };
}

describe("aomi.agent threads and turns", () => {
  it("streams this turn's tool calls, then answers the reply and open commits", async () => {
    const { aomi } = backend();
    const turn = aomi.agent.thread("thread-1").send("Swap 0.1 ETH to USDC");

    const steps = [];
    for await (const step of turn.steps()) steps.push(step);
    expect(steps).toEqual([
      {
        id: "call-1",
        name: "get_balance",
        args: { chain_id: 8453 },
        result: { eth: "2.41" },
      },
      {
        id: "call-2",
        name: "evm_commit_txs",
        result: { status: "pending_approval" },
      },
    ]);

    const { state, reply, commits, threadId } = await turn;
    expect(state).toBe("completed");
    expect(reply).toBe("Swap is ready.");
    expect(threadId).toBe("thread-1");
    expect(commits.map((open) => [open.ref, open.state, open.kind])).toEqual([
      ["c-sign", "needs_signature", "evm_tx"],
      ["c-park", "awaiting_approval", "evm_tx"],
    ]);
    expect(commits[1]!.signUrl).toBe("https://chat.example/sign/c-park");
    for (const open of commits) open.close();
    await expect(turn.interrupt()).resolves.toBeUndefined();
  });

  it("decodes each step with the injected decoder", async () => {
    const { aomi } = backend();
    const turn = aomi.agent.thread("thread-1").send("hi");
    const titles: string[] = [];
    for await (const title of turn.steps({
      decode: (input) =>
        `${input.relatedResults?.length}:${input.toolName}:${input.argsText}`,
    }))
      titles.push(title);
    expect(titles).toEqual([
      '0:get_balance:{"chain_id":8453}',
      "1:evm_commit_txs:undefined",
    ]);
    for (const open of (await turn).commits) open.close();
  });

  it("starts a new thread with a fresh id and lists and renames threads", async () => {
    const { aomi, fetch } = backend();
    const thread = aomi.agent.thread();
    expect(thread.id).toMatch(/^[0-9a-f-]{36}$/);

    await expect(aomi.agent.threads.list({ limit: 10 })).resolves.toEqual({
      threads: [
        expect.objectContaining({ id: "thread-1", title: "Base swaps" }),
      ],
      nextCursor: undefined,
    });
    expect(String(fetch.mock.calls[0]![0])).toContain("limit=10");

    await expect(
      aomi.agent.thread("thread-1").rename("Base swaps 2"),
    ).resolves.toMatchObject({ title: "Base swaps 2" });
  });

  it("sends selected package ids on the start request", async () => {
    const { aomi, fetch } = backend();
    const packages = ["aomi/defillama"];
    const turn = aomi.agent.thread("thread-1").send("price", { packages });
    for (const open of (await turn).commits) open.close();
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toMatchObject({
      packages,
    });
  });

  it("starts a thread on an agent wallet's keys", async () => {
    const { aomi, fetch } = backend();
    const thread = aomi.agent.thread("thread-1", {
      wallet: {
        id: "aw_1",
        name: "Research bot",
        paused: false,
        archived_at: null,
        agent: null,
        last_used_at: null,
        created_at: 1,
        addresses: [
          { family: "evm", address: "0x8f3a", wallet_id: "w_4" },
          { family: "svm", address: "7piy", wallet_id: "w_5" },
        ],
        connections: [],
      },
    });
    for (const open of (await thread.send("hi")).commits) open.close();
    const start = fetch.mock.calls.find(
      ([input, init]) =>
        init?.method === "POST" &&
        new URL(String(input)).pathname === "/v1/agent/chat",
    );
    expect(JSON.parse(String(start![1]!.body)).userState).toMatchObject({
      wallet_pick: { evm: "w_4", svm: "w_5" },
    });
  });

  it("answers the reply from agent.run", async () => {
    const { aomi } = backend();
    const { reply } = await aomi.agent.run("ETH price?", {
      sessionId: "thread-1",
    });
    expect(reply).toBe("Swap is ready.");
  });

  it("rejects a failed turn with its error", async () => {
    const { aomi } = backend({
      ...finishedTurn(),
      events: [
        { ...meta(1), type: "error", message: "model unavailable" },
        {
          ...meta(2),
          type: "message",
          sender: "agent",
          content: "Something went wrong.",
        },
        { ...meta(3), type: "turn_state_changed", state: "failed" },
      ],
      commits: [],
    } as EventPage);
    const error = await aomi.agent
      .thread("thread-1")
      .send("hi")
      .then(
        () => undefined,
        (caught: unknown) => caught,
      );
    expect(isAomiError(error, "turn_failed")).toBe(true);
    expect((error as Error).message).toBe("model unavailable");
  });

  it("resolves a hand-off as awaiting_approval and can still interrupt it", async () => {
    const { aomi, fetch } = backend({
      ...finishedTurn(),
      events: [
        { ...meta(1), type: "turn_state_changed", state: "awaiting_action" },
      ],
      commits: [commit("c-sign")],
    } as EventPage);
    const turn = aomi.agent.thread("thread-1").send("swap");
    const { state, commits } = await turn;
    expect(state).toBe("awaiting_approval");
    expect(commits).toHaveLength(1);
    await turn.interrupt();
    const interrupt = fetch.mock.calls.find(([url]) =>
      String(url).endsWith("/interrupt"),
    );
    expect(JSON.parse(String(interrupt?.[1]?.body))).toEqual({
      turnId: "turn-1",
    });
    for (const open of commits) open.close();
  });

  it("keeps steps from other turn ids after the user message and backfills trailing arguments", async () => {
    const { aomi } = backend({
      ...finishedTurn(),
      events: [
        {
          ...meta(1, "turn-0"),
          type: "tool_complete",
          id: "old",
          tool_name: "x",
          result: {},
        },
        { ...meta(2), type: "message", sender: "user", content: "swap" },
        {
          ...meta(3),
          type: "tool_complete",
          id: "t",
          call_id: "call-1",
          tool_name: "evm_commit_txs",
          result: {},
        },
        {
          ...meta(4),
          type: "message",
          sender: "agent",
          content: "",
          tool_call_id: "call-1",
          tool_arguments: { chain_id: 8453 },
        },
        {
          ...meta(5, "turn-2"),
          type: "tool_complete",
          id: "u",
          call_id: "call-2",
          tool_name: "get_receipt",
          result: {},
        },
        {
          ...meta(6),
          type: "message",
          sender: "agent",
          content: "Swapped.",
        },
        { ...meta(7), type: "turn_state_changed", state: "complete" },
      ],
      commits: [],
    } as EventPage);
    const steps = [];
    for await (const step of aomi.agent.thread("thread-1").send("swap").steps())
      steps.push(step);
    expect(steps).toEqual([
      {
        id: "call-1",
        name: "evm_commit_txs",
        result: {},
        args: { chain_id: 8453 },
      },
      { id: "call-2", name: "get_receipt", result: {} },
    ]);
  });
});

describe("thread.history()", () => {
  it("groups the page into turns with their steps, replies and working time", async () => {
    const event = (sequence: number, turn: string, seconds: number) => ({
      ...meta(sequence, turn),
      occurred_at: seconds,
    });
    const page = {
      session_id: "thread-1",
      cursor: "c-9",
      has_more: false,
      active_wallet: { evm: "w_1" },
      events: [
        {
          ...event(1, "t1", 100),
          type: "message",
          sender: "user",
          content: "Balance?",
        },
        {
          ...event(2, "t1", 104),
          type: "tool_complete",
          id: "s1",
          call_id: "c1",
          tool_name: "get_balance",
          result: { eth: "1" },
        },
        {
          ...event(3, "t1", 106),
          type: "message",
          sender: "agent",
          content: "1 ETH.",
        },
        {
          ...event(4, "t2", 200),
          type: "message",
          sender: "user",
          content: "Swap it",
        },
        {
          ...event(5, "t2", 230),
          type: "message",
          sender: "agent",
          content: "Approve it.",
        },
        // After approval, a callback turn continues it: not working time.
        {
          ...event(6, "t3", 300),
          type: "message",
          sender: "agent",
          content: "Swapped.",
        },
      ],
    } as unknown as EventPage;
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json(page),
    );
    const aomi = new Aomi({
      baseUrl: "https://chat.example",
      guest: false,
      fetch,
    });

    const history = await aomi.agent
      .thread("thread-1")
      .history({ decode: (input) => input.toolName });

    expect(history.activeWallet).toEqual({ evm: "w_1" });
    expect(history.turns).toEqual([
      {
        text: "Balance?",
        steps: ["get_balance"],
        replies: ["1 ETH."],
        seconds: 6,
      },
      {
        text: "Swap it",
        steps: [],
        replies: ["Approve it.", "Swapped."],
        seconds: 30,
      },
    ]);
    expect(history.messages.map((message) => message.text)).toEqual([
      "Balance?",
      "1 ETH.",
      "Swap it",
      "Approve it.",
      "Swapped.",
    ]);
  });
});

describe("one client for chat and code mode", () => {
  const agentWallet = {
    id: "c791ac63-b531-46c2-9dd7-deebb74a7431",
    paused: false,
    archived_at: null,
    created_at: 1,
    agent: null,
    last_used_at: null,
    name: "Trader",
    addresses: [],
    connections: [],
  };
  const chat = "/v1/agent/chat";
  const staged = {
    ...meta(2),
    type: "tool_complete",
    id: "stage",
    tool_name: "evm_stage_tx",
    result: {},
  };
  const answer = [
    {
      ...meta(3),
      type: "message",
      sender: "agent",
      content: "Review this transfer.",
      is_streaming: false,
    },
    { ...meta(4), type: "turn_state_changed", state: "complete" },
  ];
  const preview = {
    id: "bld_" + "a".repeat(32),
    digest: "b".repeat(64),
    state: "ready",
    chain: "evm:8453",
    policy: { passes: true },
    txs: [],
    price: {
      asset: "USDC",
      amount_atomic: "21000",
      quantity: "21000",
      unit: "gas",
      rate: "1000000",
    },
  };

  it("uses the completion cursor once after SSE and keeps a guest capability private", async () => {
    const cap = "cap_private";
    const seen: string[] = [];
    const aomi = new Aomi({
      guest: false,
      fetch: async (url, init) => {
        const { pathname, searchParams } = new URL(String(url));
        seen.push(pathname);
        const data = {
          session_id: "thread",
          has_more: false,
          cursor: "after",
          events: answer,
        };
        if (init?.method === "POST")
          return Response.json({
            ...data,
            started_turn_id: "turn-1",
            cursor: "before",
            events: [
              { ...meta(1), type: "turn_state_changed", state: "processing" },
              staged,
            ],
          });
        if (pathname.endsWith("/stream"))
          return new Response(
            "event: page\ndata: " + JSON.stringify(data) + "\n\n",
            { headers: { "content-type": "text/event-stream" } },
          );
        expect(searchParams.get("cursor")).toBe("before");
        return Response.json({ ...data, builds: [preview], cap });
      },
    });
    const turn = aomi.thread("thread").send("prepare");
    const steps = [];
    for await (const step of turn.steps()) steps.push(step.name);
    expect(steps).toEqual(["evm_stage_tx"]);
    const done = await turn;
    expect(done.singleBuild().id).toBe(preview.id);
    expect(done.singleBuild().exportHandle().cap).toBe(cap);
    expect(JSON.stringify(done)).not.toContain(cap);
    expect(seen).toEqual([chat, chat + "/thread/stream", chat + "/thread"]);
  });

  it("shares the wallet pin across chat and a follow-up program without changing the root client", async () => {
    const bodies: Record<string, unknown>[] = [];
    const aomi = new Aomi({
      auth: bearer("rest-token"),
      fetch: async (url, init) => {
        const request = new Request(url, init);
        const body = (await request.json()) as { sessionId: string };
        bodies.push(body);
        if (new URL(request.url).pathname === chat)
          return Response.json({
            session_id: body.sessionId,
            started_turn_id: "turn-1",
            events: answer,
            cursor: "done",
            has_more: false,
          });
        return Response.json({ value: 42, builds: [] });
      },
    });
    const wallet = { ...agentWallet };
    const trader = aomi.withWallet(wallet);
    wallet.id = "mutated";
    const turn = trader.chat("list networks");
    const result = await turn;
    expect(result.builds).toEqual([]);
    expect(result.singleBuild).toThrow();
    await turn.thread.run({ program: "return 42" });
    await aomi.chat("unbound");
    expect(bodies[0]).toMatchObject({ agent_wallet_id: agentWallet.id });
    expect(bodies[1]).toMatchObject({
      agent_wallet_id: agentWallet.id,
      session: result.threadId,
    });
    expect(bodies[2]).not.toHaveProperty("agent_wallet_id");
    expect(bodies).toHaveLength(3);
  });

  it("rejects all pinned wallet overrides and unusable wallet choices before submission", () => {
    const { aomi, fetch } = backend();
    const trader = aomi.withWallet(agentWallet);
    const invalid = [
      () => aomi.withWallet({ ...agentWallet, paused: true }),
      () => aomi.withWallet({ ...agentWallet, archived_at: 1 }),
      () => trader.chat("x", { sender: signer }),
      () => trader.chat("x", { userState: { wallet_pick: { evm: "w_1" } } }),
      () => trader.thread().send("x", { agentWalletId: "other" }),
      () => trader.thread().run({ program: "return 42", sender: signer }),
      () => trader.tx({ chain: 1, to: signer }, { sender: signer }),
      () => trader.call("quote", {}, { agentWalletId: "other" }),
    ];
    for (const call of invalid)
      expect(call).toThrow(
        expect.objectContaining({ code: "wallet_mismatch" }),
      );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("never attaches another turn's Builds to this turn", async () => {
    const data = {
      session_id: "thread",
      started_turn_id: "turn-1",
      cursor: "after",
      has_more: false,
      events: [staged, ...answer],
    };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json(data))
      .mockResolvedValueOnce(
        Response.json({
          ...data,
          events: answer.map((event) => ({ ...event, turn_id: "another" })),
          cap: "cap_another",
          builds: [preview],
        }),
      );
    const aomi = new Aomi({ guest: false, fetch });
    await expect(aomi.thread("thread").send("prepare")).rejects.toMatchObject({
      code: "turn_mismatch",
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("aborts before sending when cancelled", async () => {
    const { aomi, fetch } = backend();
    const signal = AbortSignal.abort(new Error("stop"));
    await expect(
      aomi.chat("cancel", { signal }).then((r) => r),
    ).rejects.toThrow("stop");
    expect(fetch).not.toHaveBeenCalled();
  });
});
