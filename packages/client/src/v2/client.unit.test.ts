// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { Aomi, PaymentRequired, x402 } from "./index";

const id = "bld_" + "a".repeat(32);
const digest = "b".repeat(64);
const cap = "cap_private";
const price = {
  asset: "USDC",
  amount_atomic: "21000",
  quantity: "21000",
  unit: "gas",
  rate: "1000000",
};
const preview = {
  id,
  digest,
  state: "ready",
  chain: "evm:8453",
  network: "eip155:8453",
  policy: { passes: true },
  price,
  txs: [],
  review_url: "https://aomi.dev/b/" + id + "#rcap_secret",
};
const ok = (data: unknown, status = 200, headers?: HeadersInit) =>
  Response.json(data, { status, headers });
const run = { value: 42, cap, builds: [preview] };
function client(...responses: Response[]) {
  const requests: Request[] = [];
  const aomi = new Aomi({
    environment: "staging",
    fetch: async (input, init) => {
      requests.push(new Request(input, init));
      return responses.shift()!;
    },
  });
  return { aomi, requests };
}
const input = { program: "x=42\nreturn $x" };
const payTo = "0x" + "1".repeat(40);
const network = "eip155:84532";
const asset = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const signTypedData = vi.fn(async () => "0x" + "1".repeat(130));
const method = x402(
  { evm: { address: payTo, signTypedData, chainId: 84532 } },
  { network, asset, payTo },
);
function challenge(amount = "21000") {
  const resource = {
    url: "https://api-staging.aomi.dev/v1/builds/" + id + "/retrieve",
  };
  const accepts = [
    {
      network,
      asset,
      payTo,
      amount,
      scheme: "exact",
      maxTimeoutSeconds: 60,
      extra: { name: "USDC", version: "2" },
    },
  ];
  return ok(
    { code: "payment_required", next: [{ url: preview.review_url }] },
    402,
    {
      "payment-required": btoa(
        JSON.stringify({ x402Version: 2, resource, accepts }),
      ),
    },
  );
}
describe("anonymous Build flow", () => {
  it("handles values, many Builds and errors without silently picking a Build", async () => {
    const { aomi } = client(
      ok({ value: 42, builds: [] }),
      ok({ ...run, builds: [preview, preview] }),
      ok({ error: "failed", builds: [] }),
    );
    const read = await aomi.run(input);
    expect(read.value).toBe(42);
    expect(() => read.singleBuild()).toThrow("received 0");
    const multi = await aomi.run(input);
    expect(() => multi.singleBuild()).toThrow("received 2");
    await expect(aomi.run(input)).rejects.toThrow("failed");
  });
  it("serializes literal values, simulates and never logs handles", async () => {
    const { aomi, requests } = client(ok(run), ok(preview), challenge());
    const description = 'x"\n$(other)';
    const result = await aomi.tx(
      { chain: 8453, to: payTo, description },
      { sender: payTo, idempotencyKey: "stable" },
    );
    const b = result.singleBuild();
    expect(b.price.amount).toBe("0.021");
    expect(b.reviewUrl).toBe(preview.review_url);
    expect(JSON.stringify(result)).not.toContain("cap_");
    expect(requests[0].headers.get("idempotency-key")).toBe("stable");
    const { plan } = await requests[0].json();
    expect(plan.stmts[0].pipeline[0].args.at(-1).value.value.value).toBe(
      description,
    );
    expect(plan.stmts[1].pipeline[0].tool).toBe("evm_simulate");
    const restored = await aomi.builds.restore(b.exportHandle());
    const error = await restored.retrieve().catch((e) => e);
    expect(error).toBeInstanceOf(PaymentRequired);
    expect(error.x402).toBeTruthy();
    expect(JSON.stringify(error)).not.toContain("cap_");
    expect(requests[1].headers.get("authorization")).toBe("Bearer " + cap);
    expect(await requests[2].json()).toEqual({ digest });
    expect(requests[2].redirect).toBe("error");
  });
  it("refuses cross-environment and changed handles and blocked senders", async () => {
    const { aomi, requests } = client(
      ok(run),
      ok({ ...preview, digest: "c".repeat(64) }),
      ok({ ...preview, signer: { custody: "aomi" } }),
    );
    const b = (await aomi.run(input)).singleBuild();
    await expect(
      new Aomi().builds.restore(b.exportHandle()),
    ).rejects.toMatchObject({ code: "wrong_environment" });
    await expect(b.refresh()).rejects.toMatchObject({
      code: "digest_mismatch",
    });
    await b.refresh();
    expect(b.can.retrieve).toBe(false);
    await expect(b.retrieve()).rejects.toMatchObject({
      code: "sender_managed",
    });
    expect(requests).toHaveLength(3);
  });
  it("caps both the preview and challenge before signing", async () => {
    signTypedData.mockClear();
    const { aomi, requests } = client(ok(run), challenge("21001"));
    const b = (await aomi.run(input)).singleBuild();
    await expect(
      b.retrieve({ payment: { method, maxPrice: "0.020999" } }),
    ).rejects.toMatchObject({ code: "price_above_limit" });
    await expect(
      b.retrieve({ payment: { method, maxPrice: "1" } }),
    ).rejects.toMatchObject({ code: "checkout_failed" });
    expect(signTypedData).not.toHaveBeenCalled();
    expect(requests).toHaveLength(2);
  });
  it("signs one x402 retry, preserves request identity, and never pays again", async () => {
    signTypedData.mockClear();
    const bundle = {
      id,
      digest,
      txs: [{ id: 1 }],
      receipt: { price, purchased_at: 1 },
    };
    const { aomi, requests } = client(
      ok(run),
      challenge(),
      ok(bundle),
      ok(bundle),
    );
    const b = (await aomi.run(input)).singleBuild();
    const payment = { method, maxPrice: "0.021" };
    expect((await b.retrieve({ payment })).transactions).toEqual(bundle.txs);
    expect(b.purchased).toBe(true);
    await b.retrieve({ payment });
    expect(signTypedData).toHaveBeenCalledTimes(1);
    expect(requests[2].headers.has("payment-signature")).toBe(true);
    expect(requests[1].headers.get("idempotency-key")).toBe(
      requests[2].headers.get("idempotency-key"),
    );
    expect(requests[3].headers.has("payment-signature")).toBe(false);
  });
});

it("validates descriptor inputs before running a program", async () => {
  const { aomi, requests } = client();
  await expect(
    aomi.call(
      {
        name: "quote",
        description: "quote",
        input_schema: { type: "object", required: ["amount"] },
      },
      {},
    ),
  ).rejects.toThrow("amount");
  expect(requests).toHaveLength(0);
});

it("requires the original idempotency key and capability to replay", async () => {
  const { aomi, requests } = client(
    ok(run),
    ok(run),
    ok({ ...run, builds: [] }),
  );
  const original = { ...input, idempotencyKey: "once" };
  const replay = (await aomi.run(original)).singleBuild().exportHandle();
  await expect(aomi.run({ ...input, replay })).rejects.toThrow("Replay");
  await aomi.run({ ...original, replay });
  expect(requests[1].headers.get("authorization")).toBe("Bearer " + cap);
  expect(requests[1].headers.get("idempotency-key")).toBe("once");
  await expect(aomi.run({ ...original, replay })).rejects.toMatchObject({
    code: "replay_mismatch",
  });
});

describe("account-owned Builds", () => {
  const auth = vi.fn(async () => ({
    resource: "https://aomi.chat/v1" as const,
    scopes: ["aomi:act"],
    expiresAt: Date.now() + 60000,
    accessToken: "account",
  }));
  it("keeps discovery public and restricts an account checkout to explicit credits", async () => {
    const requests: Request[] = [];
    const aomi = new Aomi({
      auth,
      fetch: async (input, init) => {
        const request = new Request(input, init);
        requests.push(request);
        if (request.url.includes("catalog")) return ok({ guide: "guide" });
        if (request.url.endsWith("/run")) return ok({ builds: [preview] });
        if (request.method === "GET") return ok(preview);
        return ok({
          id,
          digest,
          txs: [{ id: 1 }],
          receipt: { price, purchased_at: 1 },
        });
      },
    });
    await aomi.tools.dsl();
    expect(requests[0].headers.has("authorization")).toBe(false);
    const b = (await aomi.run({ ...input, sender: payTo })).singleBuild();
    expect(b.exportHandle().cap).toBeUndefined();
    expect(requests[1].headers.get("authorization")).toBe("Bearer account");
    await expect(b.retrieve()).rejects.toMatchObject({
      code: "payment_required",
    });
    await expect(
      b.retrieve({ payment: { method, maxPrice: "1" } }),
    ).rejects.toMatchObject({ code: "payment_required" });
    expect(requests).toHaveLength(2);
    const resumed = await aomi.builds.get(id);
    await resumed.retrieve({ payment: { method: "credits", maxPrice: "0.1" } });
    expect(await requests[3].json()).toEqual({
      digest,
      max_price_atomic: "21000",
    });
    expect(auth).toHaveBeenLastCalledWith({
      resource: "https://aomi.chat/v1/pipeline",
      scopes: ["aomi:act"],
    });
  });
  it("requires managed ownership and execute scope, then retries with a zero spending ceiling", async () => {
    const requests: Request[] = [];
    const execute = vi.fn(async () => ({
      ...(await auth()),
      scopes: ["aomi:execute"],
    }));
    const aomi = new Aomi({
      auth: execute,
      fetch: async (input, init) => {
        const request = new Request(input, init);
        requests.push(request);
        return request.method === "GET"
          ? ok({ ...preview, signer: { custody: "aomi", yours: true } })
          : ok({ build: id });
      },
    });
    const b = await aomi.builds.get(id);
    expect(b.can.commit).toBe(true);
    await expect(b.retrieve()).rejects.toMatchObject({
      code: "sender_managed",
    });
    await b.commit({ payment: { method: "credits", maxPrice: "0.03" } });
    await b.commit();
    expect(execute).toHaveBeenLastCalledWith({
      resource: "https://aomi.chat/v1/pipeline",
      scopes: ["aomi:execute"],
    });
    expect(await requests[1].json()).toEqual({
      digest,
      max_price_atomic: "21000",
    });
    expect(await requests[2].json()).toEqual({ digest, max_price_atomic: "0" });
  });
  it("does not send credentials to a different environment or downgrade to anonymous", async () => {
    const fetch = vi.fn();
    const aomi = new Aomi({ environment: "staging", auth, fetch });
    await expect(aomi.run(input)).rejects.toMatchObject({
      code: "invalid_token",
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});

it("builds ordered references, assertions and explicit simulations within one program", async () => {
  const { aomi, requests } = client(ok(run));
  const plan = aomi.program();
  const q = plan.call<{ out: string; id: string }>("quote", {});
  plan.assert(q.field("out"), "ge", "100");
  const staged = plan.call("swap_stage", { quote: q.field("id") });
  plan.simulate("evm", staged.field("steps"));
  plan.return(q);
  expect(() => plan.call("ignored", {})).toThrow("after return");
  expect(() => aomi.program().call("other", { nested: [q] })).toThrow(
    "different program",
  );
  await aomi.run({ plan });
  const { stmts } = (await requests[0].json()).plan;
  expect(stmts[1].lhs).toEqual({
    expr: "ref",
    root: "step0",
    path: [{ seg: "field", of: "out" }],
  });
  expect(stmts[3].pipeline[0].args[0].value.root).toBe("step2");
});

it("never retries an ambiguous write or exposes the underlying request", async () => {
  const fetch = vi.fn(async () => {
    throw new Error("transport cap_secret");
  });
  const aomi = new Aomi({ fetch });
  await expect(aomi.run(input)).rejects.toMatchObject({
    code: "network_error",
    retryable: false,
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  await expect(
    aomi.run({ ...input, signal: AbortSignal.abort() }),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(fetch).toHaveBeenCalledTimes(1);
});

const grant = async () => ({
  resource: "https://aomi.chat/v1" as const,
  scopes: ["aomi:execute"],
  accessToken: "account",
  expiresAt: Date.now() + 60000,
});
it("restricts server keys to the project and never falls back to user credits", async () => {
  const apiKey = ("aomi_pk_" + "c".repeat(64)) as `aomi_pk_${string}`;
  const requests: Request[] = [];
  const aomi = new Aomi({
    apiKey,
    fetch: async (input, init) => {
      const req = new Request(input, init);
      requests.push(req);
      if (req.url.endsWith("/run")) return ok({ builds: [preview] });
      return ok({ id, digest, txs: [], receipt: { price, purchased_at: 1 } });
    },
  });
  expect(() => new Aomi({ apiKey, auth: grant })).toThrow();
  await expect(aomi.chat("message")).rejects.toMatchObject({
    code: "project_forbidden",
  });
  await expect(aomi.run(input)).rejects.toThrow("sender");
  const b = (await aomi.run({ ...input, sender: payTo })).singleBuild();
  await expect(
    b.retrieve({ payment: { method: "credits", maxPrice: "1" } }),
  ).rejects.toMatchObject({ code: "payment_required" });
  await b.retrieve({ payment: { method: "project", maxPrice: "0.1" } });
  expect(requests).toHaveLength(2);
  expect(requests[0].headers.get("authorization")).toBe("Bearer " + apiKey);
  expect(await requests[1].json()).toEqual({
    digest,
    max_price_atomic: "21000",
  });
  expect(JSON.stringify(aomi)).not.toContain(apiKey);
});
it("streams only the active turn and reuses the Build decoder for chat and follow-up", async () => {
  const requests: Request[] = [];
  const pages = [
    { session_id: "s1", started_turn_id: "t", events: [] },
    {
      session_id: "s1",
      cursor: "c",
      events: [
        {
          type: "message",
          sender: "agent",
          content: "past",
          turn_id: "old",
          event_id: "old",
        },
        {
          type: "message",
          sender: "agent",
          content: "review",
          turn_id: "t",
          event_id: "1",
        },
        {
          type: "turn_state_changed",
          state: "complete",
          turn_id: "t",
          event_id: "2",
        },
      ],
      builds: [preview],
    },
    { builds: [] },
    { session_id: "s1", started_turn_id: "t2", events: [] },
    {
      session_id: "s1",
      cursor: "c2",
      events: [
        {
          type: "turn_state_changed",
          turn_id: "t2",
          state: "complete",
          event_id: "3",
        },
      ],
    },
  ];
  const client = new Aomi({
    auth: grant,
    fetch: async (input, init) => {
      requests.push(new Request(input, init));
      return ok(pages.shift());
    },
  });
  const onEvent = vi.fn();
  const result = await client.chat("hello", { onEvent });
  expect(onEvent).toHaveBeenCalledTimes(2);
  expect(result.reply).toBe("review");
  expect(result.singleBuild().id).toBe(id);
  await result.session.run(input);
  await result.session.chat("continue");
  expect((await requests[2].json()).session).toBe("s1");
  expect((await requests[3].json()).sessionId).toBe("s1");
  expect(requests[0].headers.get("authorization")).toBe("Bearer account");
});
it("resumes pending input without starting a new turn", async () => {
  const responses = [
    {
      session_id: "s",
      cursor: "next",
      events: [
        {
          type: "action",
          request: { type: "user_input" },
          id: "a",
          revision: 1,
          state: "pending",
          turn_id: "t",
          event_id: "1",
        },
        {
          type: "turn_state_changed",
          turn_id: "t",
          state: "awaiting_action",
          event_id: "2",
        },
      ],
    },
    { action: {} },
    {
      session_id: "s",
      cursor: "end",
      events: [
        {
          type: "turn_state_changed",
          turn_id: "t",
          state: "complete",
          event_id: "3",
        },
      ],
    },
  ];
  const requests: Request[] = [];
  const client = new Aomi({
    auth: grant,
    fetch: async (input, init) => {
      requests.push(new Request(input, init));
      return ok(responses.shift());
    },
  });
  const turn = await client.resume({
    sessionId: "s",
    turnId: "t",
    cursor: "start",
  });
  expect((await turn.respond(turn.actions[0], "yes")).state).toBe("complete");
  expect(requests[2].url).toContain("cursor=next");
  expect((await requests[1].json()).result).toEqual({
    status: "user_input",
    value: "yes",
  });
});
it("recovers a managed execution and polls the exact owner thread without resubmitting", async () => {
  const leg = {
    commit_id: "c",
    thread_id: "thread",
    chain_family: "evm",
    state: "submitted",
    version: 1,
  };
  const requests: Request[] = [];
  const client = new Aomi({
    auth: grant,
    fetch: async (input, init) => {
      const req = new Request(input, init);
      requests.push(req);
      return ok(
        requests.length === 1
          ? {
              ...preview,
              state: "committed",
              commit: { build: id, commits: [leg] },
            }
          : { ...leg, state: "confirmed", transaction_id: "hash", version: 2 },
      );
    },
  });
  const execution = (await client.builds.get(id)).execution!;
  expect((await execution.wait()).status).toBe("confirmed");
  expect(requests[1].headers.get("x-thread-id")).toBe("thread");
  expect(requests[1].method).toBe("GET");
  expect(execution.hashes).toEqual(["hash"]);
});
it("keeps source and destination outcomes separate and stops observation on cancellation", async () => {
  const { aomi } = client(ok({ ...preview, state: "purchased" }));
  const b = await aomi.builds.get(id, { cap });
  const execution = b.track(["hash"], {
    source: async () => "confirmed",
    delivery: async () => "pending",
  });
  expect((await execution.refresh()).status).toBe("delivery_pending");
  await expect(
    execution.wait({ signal: AbortSignal.abort() }),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(
    (await execution.withDelivery(async () => "delivered").refresh()).status,
  ).toBe("delivered");
  expect(
    (await b.track(["hash"], { source: async () => "reverted" }).wait()).status,
  ).toBe("reverted");
});

it("preflights aggregate spend and skips only dependents when explicitly requested", async () => {
  const builds = [
    preview,
    { ...preview, id: "bld_" + "c".repeat(32) },
    { ...preview, id: "bld_" + "d".repeat(32) },
  ];
  const { aomi, requests } = client(
    ok({ ...run, builds }),
    ok({ code: "refused" }, 409),
    ok({
      id: builds[2].id,
      digest,
      txs: [],
      receipt: { price, purchased_at: 1 },
    }),
  );
  const result = await aomi.run(input);
  const payment = { method, maxPrice: "0.1" };
  await expect(
    result.retrieveAll({ payment, maxTotal: "0.062999" }),
  ).rejects.toMatchObject({ code: "price_above_limit" });
  expect(requests).toHaveLength(1);
  const results = await result.retrieveAll({
    payment,
    maxTotal: "0.063",
    continueIndependent: true,
    dependsOn: { [builds[1].id]: [id] },
  });
  expect(results.map((x) => x.status)).toEqual([
    "failed",
    "skipped",
    "retrieved",
  ]);
  expect(requests).toHaveLength(3);
});
it("detects catalog drift before a pinned tool can run", async () => {
  const { bindTool } = await import("./index");
  const pin = {
    name: "quote",
    input_schema: { type: "object", required: ["amount"] },
  };
  const { aomi, requests } = client(
    ok({ tool: { ...pin, input_schema: { type: "object" } } }),
  );
  await expect(bindTool(aomi, pin)).rejects.toMatchObject({
    code: "schema_changed",
  });
  expect(requests).toHaveLength(1);
});
