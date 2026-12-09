import { createPaymentClient } from "@aomi-labs/client";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { describe, expect, it, vi } from "vitest";
import {
  createBuildsApi,
  formatAtomic,
  parseReviewLink,
  ReviewError,
  type BuildPrice,
  type PaymentClient,
} from "./build-review-api";

const ID = "bld_0123456789abcdef0123456789abcdef";
const CAP = "cap_AbC-dEf_0123456789";
const API = "https://api-staging.aomi.dev";
const DIGEST = "ab".repeat(32);
const PAY_TO = "0x00000000000000000000000000000000000000aa";
const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const PRICE: BuildPrice = { asset: "USDC", amount_atomic: "12000" };

describe("parseReviewLink", () => {
  it("takes the Build id from the path and the cap from the fragment", () => {
    expect(parseReviewLink(ID, `#${CAP}`)).toEqual({ id: ID, cap: CAP });
    expect(parseReviewLink(ID, CAP)).toEqual({ id: ID, cap: CAP });
    expect(parseReviewLink(ID, `#${encodeURIComponent(CAP)}`)).toEqual({
      id: ID,
      cap: CAP,
    });
  });

  it("accepts the review link's per-Build rcap_", () => {
    const rcap = "rcap_AbC-dEf_0123456789";
    expect(parseReviewLink(ID, `#${rcap}`)).toEqual({ id: ID, cap: rcap });
  });

  it.each([
    ["no fragment", ID, ""],
    ["an empty fragment", ID, "#"],
    ["a cap with spaces", ID, "#cap_has spaces"],
    ["a cap with a query", ID, "#cap_abcdefgh?x=1"],
    ["a malformed escape", ID, "#cap_%E0%A4%A"],
    ["a cap without a known prefix", ID, "#xcap_AbC-dEf_0123456789"],
    ["a session id", "ses_0123456789abcdef0123456789abcdef", `#${CAP}`],
    ["an uppercase id", ID.toUpperCase(), `#${CAP}`],
  ])("rejects %s", (_, id, hash) => {
    expect(parseReviewLink(id, hash)).toBeNull();
  });
});

describe("formatAtomic", () => {
  it.each([
    ["12000", "0.012"],
    ["1000000", "1"],
    ["1234567", "1.234567"],
    ["0", "0"],
  ])("formats %s as %s USDC", (atomic, shown) => {
    expect(formatAtomic(atomic)).toBe(shown);
  });
});

describe("read", () => {
  it("sends the cap as a bearer and clamps the long-poll", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ id: ID, state: "ready" }),
    );
    const api = createBuildsApi({
      apiBase: `${API}/`,
      link: { id: ID, cap: CAP },
      fetchImpl,
    });

    await api.read(60_000);

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(`${API}/v1/builds/${ID}?wait_ms=25000`);
    expect(new Headers(init.headers).get("authorization")).toBe(
      `Bearer ${CAP}`,
    );
  });

  it("surfaces the API's code, reason and fix", async () => {
    const api = createBuildsApi({
      apiBase: API,
      link: { id: ID, cap: CAP },
      fetchImpl: async () =>
        Response.json(
          {
            code: "cap_invalid",
            reason: "This cap does not open this Build.",
            fix: "Ask for a new review link.",
            retryable: false,
            next: [],
          },
          { status: 403 },
        ),
    });

    const error = await api.read(0).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ReviewError);
    expect(error).toMatchObject({
      code: "cap_invalid",
      reason: "This cap does not open this Build.",
      fix: "Ask for a new review link.",
    });
    expect(String((error as Error).message)).not.toContain(CAP);
  });
});

function challenge(amount: string): Response {
  const paymentRequired = {
    x402Version: 2,
    resource: { url: `${API}/v1/builds/${ID}/retrieve` },
    accepts: [
      {
        scheme: "exact",
        network: "eip155:8453",
        amount,
        asset: USDC_BASE,
        payTo: PAY_TO,
        maxTimeoutSeconds: 300,
        extra: { name: "USD Coin", version: "2" },
      },
    ],
  };
  return Response.json(
    { code: "payment_required", reason: "Pay to retrieve.", fix: "" },
    {
      status: 402,
      headers: { "payment-required": btoa(JSON.stringify(paymentRequired)) },
    },
  );
}

function payer(): PaymentClient {
  const account = privateKeyToAccount(generatePrivateKey());
  const client = createPaymentClient(
    {
      evm: {
        address: account.address,
        chainId: 8453,
        signTypedData: async ({ typedData }) =>
          account.signTypedData(
            typedData as Parameters<typeof account.signTypedData>[0],
          ),
      },
    },
    { amount: PRICE.amount_atomic },
  );
  if (!client) throw new Error("payment client");
  return client;
}

const TXS = [{ to: PAY_TO, value: "0", data: "0x" }];

describe("retrieve", () => {
  it("pays the 402 challenge with an EIP-3009 signature and retries", async () => {
    const requests: Request[] = [];
    const fetchImpl = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        requests.push(request.clone());
        return request.headers.has("payment-signature")
          ? Response.json(
              { txs: TXS, receipt: { id: "rcpt_1" } },
              { headers: { "payment-response": "settled" } },
            )
          : challenge("12000");
      },
    );
    const pay = vi.fn(payer);
    const api = createBuildsApi({
      apiBase: API,
      link: { id: ID, cap: CAP },
      fetchImpl: fetchImpl as typeof fetch,
    });

    const result = await api.retrieve({
      digest: DIGEST,
      clientRequestId: "req-1",
      pay,
    });

    expect(result).toEqual({ txs: TXS, receipt: { id: "rcpt_1" } });
    expect(pay).toHaveBeenCalledTimes(1);
    expect(requests).toHaveLength(2);
    for (const request of requests) {
      expect(request.method).toBe("POST");
      expect(request.url).toBe(`${API}/v1/builds/${ID}/retrieve`);
      expect(request.headers.get("authorization")).toBe(`Bearer ${CAP}`);
      expect(await request.json()).toEqual({
        digest: DIGEST,
        client_request_id: "req-1",
      });
    }
    expect(requests[0].headers.has("payment-signature")).toBe(false);
    const signature = JSON.parse(
      atob(requests[1].headers.get("payment-signature")!),
    ) as {
      x402Version: number;
      payload: { authorization: { to: string; value: string } };
    };
    expect(signature.x402Version).toBe(2);
    expect(signature.payload.authorization.value).toBe("12000");
    expect(signature.payload.authorization.to.toLowerCase()).toBe(PAY_TO);
  });

  it("refuses to sign for more than the price shown", async () => {
    const fetchImpl = vi.fn(async () => challenge("20000"));
    const api = createBuildsApi({
      apiBase: API,
      link: { id: ID, cap: CAP },
      fetchImpl,
    });

    const error = await api
      .retrieve({ digest: DIGEST, clientRequestId: "req-2", pay: payer })
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: "price_changed" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("skips payment when the Build is free or already paid", async () => {
    const pay = vi.fn(payer);
    const api = createBuildsApi({
      apiBase: API,
      link: { id: ID, cap: CAP },
      fetchImpl: async () => Response.json({ txs: TXS, receipt: null }),
    });

    const result = await api.retrieve({
      digest: DIGEST,
      clientRequestId: "req-3",
      pay,
    });

    expect(result.txs).toEqual(TXS);
    expect(pay).not.toHaveBeenCalled();
  });

  it("reports a payment the server refused with its own reason", async () => {
    const fetchImpl = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) =>
        new Request(input, init).headers.has("payment-signature")
          ? Response.json(
              {
                code: "payment_invalid",
                reason: "The USDC balance is too low.",
                fix: "Add USDC on Base and try again.",
                retryable: true,
              },
              { status: 400 },
            )
          : challenge("12000"),
    );
    const api = createBuildsApi({
      apiBase: API,
      link: { id: ID, cap: CAP },
      fetchImpl: fetchImpl as typeof fetch,
    });

    const error = await api
      .retrieve({ digest: DIGEST, clientRequestId: "req-4", pay: payer })
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({
      code: "payment_invalid",
      reason: "The USDC balance is too low.",
      fix: "Add USDC on Base and try again.",
      retryable: true,
    });
  });
});
