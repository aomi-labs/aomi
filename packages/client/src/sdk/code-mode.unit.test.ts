// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { Aomi, PaymentRequired, projectKey, x402, isAomiError } from "../index";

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
    baseUrl: "https://staging.aomi.chat",
    fetch: async (input, init) => {
      requests.push(new Request(input, init));
      return responses.shift()!;
    },
  });
  return { aomi, requests };
}
const input = { code: "return 42" };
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
  it("passes raw calldata in the stage tool's structured data argument", async () => {
    const { aomi, requests } = client(ok(run));
    await aomi.tx({ chain: 8453, to: payTo, data: "0x1234" });
    const { revision, code } = await requests[0].json();
    expect(revision).toBe(1);
    expect(code).toContain(
      JSON.stringify({ signature: "", args: [], raw: "0x1234" }),
    );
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
    const request = await requests[0].json();
    expect(request.revision).toBe(1);
    expect(request.code).toContain(
      JSON.stringify({ signature: "", args: [], raw: "0x" }),
    );
    expect(request.code).toContain(JSON.stringify(description));
    expect(request.code).toContain("evm_simulate");
    expect(request.code).not.toContain(description);
    const restored = await aomi.builds.restore(b.exportHandle());
    const error = await restored.retrieve().catch((e) => e);
    expect(error).toBeInstanceOf(PaymentRequired);
    expect(error.x402).toBeTruthy();
    expect(isAomiError(error, "payment_required")).toBe(true);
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
    expect(b.actions.retrieve.available).toBe(false);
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
  it("stops at a second offer even if the first proof settled", async () => {
    signTypedData.mockClear();
    const another = challenge();
    another.headers.set(
      "payment-response",
      btoa(JSON.stringify({ success: true })),
    );
    const { aomi, requests } = client(ok(run), challenge(), another);
    const build = (await aomi.run(input)).singleBuild();
    await expect(
      build.retrieve({ payment: { method, maxPrice: "1" } }),
    ).rejects.toBeInstanceOf(PaymentRequired);
    expect(signTypedData).toHaveBeenCalledTimes(1);
    expect(requests).toHaveLength(3);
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
    expect(b.state).toBe("purchased");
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
  it("keeps checkout and newer reads when a slow refresh finishes last", async () => {
    let release!: (response: Response) => void;
    const slow = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(ok(preview))
      .mockReturnValueOnce(slow)
      .mockResolvedValueOnce(ok({ ...preview, warnings: ["updated"] }))
      .mockResolvedValueOnce(
        ok({ id, digest, txs: [], receipt: { price, purchased_at: 1 } }),
      );
    const aomi = new Aomi({ oauth: auth, fetch });
    const b = await aomi.builds.get(id);
    const pending = b.refresh();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    await b.refresh();
    await b.retrieve({ payment: { method: "credits", maxPrice: "1" } });
    release(ok(preview));
    await pending;
    expect(b.state).toBe("purchased");
    expect(b.warnings).toEqual(["updated"]);
  });
  it("keeps discovery public and restricts an account checkout to explicit credits", async () => {
    const requests: Request[] = [];
    const aomi = new Aomi({
      oauth: auth,
      fetch: async (input, init) => {
        const request = new Request(input, init);
        requests.push(request);
        if (request.url.includes("catalog"))
          return ok({ helpers: [{ id: "bytes.slice" }] });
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
    expect(await aomi.tools.helpers("bytes")).toEqual([{ id: "bytes.slice" }]);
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
      forceRefresh: false,
      scopes: ["aomi:act"],
    });
  });
  it("requires managed ownership and execute scope, then recovers the original handle without posting again", async () => {
    const requests: Request[] = [];
    const execute = vi.fn(async () => ({
      ...(await auth()),
      scopes: ["aomi:execute"],
    }));
    const aomi = new Aomi({
      oauth: execute,
      fetch: async (input, init) => {
        const request = new Request(input, init);
        requests.push(request);
        return request.method === "GET"
          ? ok({ ...preview, signer: { custody: "aomi", yours: true } })
          : ok({
              build: id,
              digest,
              thread_id: "t",
              commits: [
                { commit_id: "a", thread_id: "t", chain_family: "evm" },
              ],
            });
      },
    });
    const b = await aomi.builds.get(id);
    expect(b.actions.commit.available).toBe(true);
    await expect(b.retrieve()).rejects.toMatchObject({
      code: "sender_managed",
    });
    const get = vi
      .spyOn(aomi.commits, "get")
      .mockRejectedValue(new Error("lost after checkout"));
    await expect(
      b.commit({ payment: { method: "credits", maxPrice: "0.03" } }),
    ).rejects.toThrow("lost after checkout");
    expect(execute).toHaveBeenLastCalledWith({
      resource: "https://aomi.chat/v1/pipeline",
      forceRefresh: false,
      scopes: ["aomi:execute"],
    });
    await b.refresh();
    expect(b.state).toBe("committed");
    const caller = new AbortController();
    await expect(b.commit({ signal: caller.signal })).rejects.toThrow(
      "lost after checkout",
    );
    caller.abort();
    expect(get).toHaveBeenLastCalledWith("a", {
      signal: expect.objectContaining({ aborted: true }),
    });
    expect(await requests[1].json()).toEqual({
      digest,
      max_price_atomic: "21000",
    });
    expect(requests).toHaveLength(3);
  });
  it("does not send credentials to a different environment or downgrade to anonymous", async () => {
    const fetch = vi.fn();
    const aomi = new Aomi({
      baseUrl: "https://staging.aomi.chat",
      oauth: auth,
      fetch,
    });
    await expect(aomi.run(input)).rejects.toMatchObject({
      code: "invalid_token",
    });
    expect(fetch).not.toHaveBeenCalled();
  });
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
    auth: projectKey(apiKey),
    fetch: async (input, init) => {
      const req = new Request(input, init);
      requests.push(req);
      if (req.url.endsWith("/run")) return ok({ builds: [preview] });
      return ok({ id, digest, txs: [], receipt: { price, purchased_at: 1 } });
    },
  });
  expect(() => new Aomi({ apiKey, oauth: grant })).toThrow();
  await expect(aomi.chat("message")).rejects.toMatchObject({
    code: "project_forbidden",
  });
  await expect(aomi.run(input)).rejects.toThrow("sender");
  await expect(
    aomi.run({ ...input, sender: payTo, session: "thread" }),
  ).rejects.toMatchObject({ code: "project_forbidden" });
  expect(requests).toHaveLength(0);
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
it("keeps a legacy private agent key off code mode requests", async () => {
  const fetch = vi.fn(async (_request: RequestInfo | URL) => ok(run));
  const client = new Aomi({ apiKey: "agent-key", fetch });
  await client.run(input);
  expect(fetch).toHaveBeenCalledOnce();
  const request = new Request(fetch.mock.calls[0][0]);
  expect(request.headers.has("Aomi-Agent-Key")).toBe(false);
});
