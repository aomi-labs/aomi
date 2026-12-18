// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { Aomi } from "./aomi";
import { bearer } from "./auth";

const signer = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const meta = (sequence: number) => ({
  event_id: `event-${sequence}`,
  sequence,
  turn_id: "turn-1",
  occurred_at: 1,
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

  const complete = {
    session_id: "thread",
    started_turn_id: "turn-1",
    cursor: "after",
    has_more: false,
    events: [staged, ...answer],
  };

  it("keeps a wallet session's chat preview without granting REST access", async () => {
    const aomi = new Aomi({
      getAccountBearer: Object.assign(async () => "wallet", { required: true }),
      fetch: async () => Response.json({ ...complete, builds: [preview] }),
    });
    const build = (await aomi.thread("thread").send("prepare")).singleBuild();
    expect(build.actions.retrieve.available).toBe(false);
    await expect(build.refresh()).rejects.toMatchObject({
      code: "invalid_token",
    });
  });

  it("uses the completion cursor once after SSE and keeps a guest capability private", async () => {
    let release!: () => void;
    const recovery = new Promise<void>((resolve) => {
      release = resolve;
    });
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
        await recovery;
        return Response.json({ ...data, builds: [preview], cap });
      },
    });
    const turn = aomi.thread("thread").send("prepare");
    const steps = [];
    for await (const step of turn.steps()) steps.push(step.name);
    expect(steps).toEqual(["evm_stage_tx"]);
    await vi.waitFor(() => expect(seen).toContain(chat + "/thread"));
    await expect(turn.interrupt()).resolves.toBeUndefined();
    release();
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
    const fetch = vi.fn();
    const aomi = new Aomi({ fetch, guest: false });
    const trader = aomi.withWallet(agentWallet);
    const invalid = [
      () => aomi.withWallet({ ...agentWallet, paused: true }),
      () => aomi.withWallet({ ...agentWallet, archived_at: 1 }),
      () => aomi.withWallet({ ...agentWallet, retired: true }),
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
    const data = complete;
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
    const fetch = vi.fn();
    const aomi = new Aomi({ fetch, guest: false });
    const signal = AbortSignal.abort(new Error("stop"));
    await expect(
      aomi.chat("cancel", { signal }).then((r) => r),
    ).rejects.toThrow("stop");
    expect(fetch).not.toHaveBeenCalled();
  });
});
