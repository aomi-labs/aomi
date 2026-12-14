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
