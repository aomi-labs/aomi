// @vitest-environment node
import type { x402Client } from "@x402/core/client";
import { describe, expect, it, vi } from "vitest";

import { Keypair, VersionedTransaction } from "@solana/web3.js";
import nacl from "tweetnacl";
import {
  createPaymentClient,
  wrapFetchWithPaymentChallenges,
  type PaymentTerms,
} from "./payment";
import { solanaSigner } from "./solana";
import { wrapFetchWithPublicApiAuthorization } from "./client";
import type { AomiOAuthTokenRequest } from "./authorization";

const PAID_URL = "https://unit.test/paid";

function paymentRequiredHeader(): string {
  return btoa(
    JSON.stringify({
      x402Version: 2,
      resource: { url: PAID_URL },
      accepts: [],
    }),
  );
}

function challenge(settled = false): Response {
  return new Response(null, {
    status: 402,
    headers: {
      "payment-required": paymentRequiredHeader(),
      ...(settled ? { "payment-response": "settlement-receipt" } : {}),
    },
  });
}

function paymentClient(
  createPaymentPayload = vi.fn(async () => ({
    x402Version: 2,
    payload: { signature: "signed" },
    accepted: {},
  })),
) {
  return {
    client: {
      createPaymentPayload,
      handlePaymentResponse: async () => undefined,
    } as unknown as x402Client,
    createPaymentPayload,
  };
}

describe("wrapFetchWithPaymentChallenges", () => {
  it.each([false, true])("preserves an account-credit 402 without signing (receipt: %s)", async (settled) => {
    const body = { code: "payment_required", error: "Insufficient account credits" };
    const exhausted = Response.json(body, { status: 402 });
    if (settled) exhausted.headers.set("payment-response", "settlement-receipt");
    const responses = settled ? [challenge(), exhausted] : [exhausted];
    const rawFetch = vi.fn(async () => responses.shift()!);
    const { client, createPaymentPayload } = paymentClient();

    const response = await wrapFetchWithPaymentChallenges(rawFetch, client)(PAID_URL);

    expect(response).toBe(exhausted);
    expect(response.status).toBe(402);
    expect(await response.json()).toEqual(body);
    expect(rawFetch).toHaveBeenCalledTimes(settled ? 2 : 1);
    expect(createPaymentPayload).toHaveBeenCalledTimes(settled ? 1 : 0);
  });

  it("reauthorizes signed retries with payments:submit", async () => {
    const scopes: string[][] = [];
    const upstream = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        return request.headers.has("payment-signature")
          ? Response.json({ ok: true })
          : challenge();
      },
    );
    const oauth = vi.fn(async (request: AomiOAuthTokenRequest) => {
      scopes.push([...request.scopes]);
      return {
        accessToken: request.scopes.join("+"),
        expiresAt: Date.now() + 60_000,
        resource: request.resource,
        scopes: request.scopes,
      };
    });
    const authorized = wrapFetchWithPublicApiAuthorization({
      fetch: upstream as typeof fetch,
      baseUrl: "https://unit.test",
      oauth,
    });
    const { client } = paymentClient();

    const response = await wrapFetchWithPaymentChallenges(authorized, client)(
      "https://unit.test/v1/pipeline/tool-calls",
      { method: "POST" },
    );

    expect(response.status).toBe(200);
    expect(scopes).toEqual([
      ["aomi:execute"],
      ["aomi:execute", "payments:submit"],
    ]);
  });

  it("settles partner and platform challenges without an unsigned replay", async () => {
    const responses = [
      challenge(),
      challenge(true),
      Response.json({ ok: true }),
    ];
    const requests: Array<{
      body: string;
      idempotencyKey: string | null;
      signed: boolean;
    }> = [];
    const rawFetch: typeof globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      requests.push({
        body: await request.clone().text(),
        idempotencyKey: request.headers.get("idempotency-key"),
        signed: request.headers.has("payment-signature"),
      });
      return responses.shift() ?? new Response(null, { status: 500 });
    };
    const { client, createPaymentPayload } = paymentClient();

    const response = await wrapFetchWithPaymentChallenges(rawFetch, client)(
      PAID_URL,
      {
        method: "POST",
        headers: { "idempotency-key": "pipeline-operation-1" },
        body: "original request",
      },
    );

    expect(response.status).toBe(200);
    expect(requests).toEqual([
      {
        body: "original request",
        idempotencyKey: "pipeline-operation-1",
        signed: false,
      },
      {
        body: "original request",
        idempotencyKey: "pipeline-operation-1",
        signed: true,
      },
      {
        body: "original request",
        idempotencyKey: "pipeline-operation-1",
        signed: true,
      },
    ]);
    expect(createPaymentPayload).toHaveBeenCalledTimes(2);
  });

  it("returns a rejected settlement without attempting another payment", async () => {
    const responses = [challenge(), challenge()];
    const rawFetch = vi.fn(
      async () => responses.shift() ?? new Response(null, { status: 500 }),
    );
    const { client, createPaymentPayload } = paymentClient();

    const response = await wrapFetchWithPaymentChallenges(
      rawFetch,
      client,
    )(PAID_URL);

    expect(response.status).toBe(402);
    expect(rawFetch).toHaveBeenCalledTimes(2);
    expect(createPaymentPayload).toHaveBeenCalledTimes(1);
  });

  it("returns a facilitator failure without retrying", async () => {
    const responses = [challenge(), new Response(null, { status: 500 })];
    const rawFetch = vi.fn(
      async () => responses.shift() ?? new Response(null, { status: 500 }),
    );
    const { client, createPaymentPayload } = paymentClient();

    const response = await wrapFetchWithPaymentChallenges(
      rawFetch,
      client,
    )(PAID_URL);

    expect(response.status).toBe(500);
    expect(rawFetch).toHaveBeenCalledTimes(2);
    expect(createPaymentPayload).toHaveBeenCalledTimes(1);
  });

  it("propagates a malformed challenge", async () => {
    const rawFetch = vi.fn(
      async () =>
        new Response(null, {
          status: 402,
          headers: { "payment-required": "not-base64" },
        }),
    );
    const { client } = paymentClient();

    await expect(
      wrapFetchWithPaymentChallenges(rawFetch, client)(PAID_URL),
    ).rejects.toThrow("Failed to parse payment requirements");
    expect(rawFetch).toHaveBeenCalledTimes(1);
  });

  it("propagates wallet rejection without sending a signed retry", async () => {
    const rawFetch = vi.fn(async () => challenge());
    const createPaymentPayload = vi.fn(async () => {
      throw new Error("User rejected payment");
    });
    const { client } = paymentClient(createPaymentPayload);

    await expect(
      wrapFetchWithPaymentChallenges(rawFetch, client)(PAID_URL),
    ).rejects.toThrow("User rejected payment");
    expect(rawFetch).toHaveBeenCalledTimes(1);
  });

  it("returns the final response after four sequential settled challenges", async () => {
    let calls = 0;
    const rawFetch = vi.fn(async () => {
      calls += 1;
      return challenge(calls > 1);
    });
    const { client, createPaymentPayload } = paymentClient();

    const response = await wrapFetchWithPaymentChallenges(
      rawFetch,
      client,
    )(PAID_URL);

    expect(response.status).toBe(402);
    expect(rawFetch).toHaveBeenCalledTimes(5);
    expect(createPaymentPayload).toHaveBeenCalledTimes(4);
  });
});

describe("createPaymentClient", () => {
  const EVM = "0x9cb9ec43b1Dcbe0ea37bfA9A99f2c9AAe2eBf2EB";
  const BASE_USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
  const GATEWAY = "0x0077777d7eba4688bdef3e311b846f25870a19b9";
  const DEVNET = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
  const DEVNET_USDC = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
  const payer = Keypair.generate();
  const payTo = Keypair.generate().publicKey.toBase58();
  const feePayer = Keypair.generate().publicKey.toBase58();

  const evmWallet = () => ({
    address: EVM,
    chainId: 1,
    signTypedData: vi.fn(
      async (_: { typedData: Record<string, unknown> }) =>
        `0x${"1".repeat(130)}`,
    ),
    switchChain: vi.fn(async () => undefined),
  });
  const pay = (
    client: x402Client | undefined,
    requirement: Record<string, unknown>,
  ) =>
    client!.createPaymentPayload({
      x402Version: 2,
      resource: { url: PAID_URL },
      accepts: [{ maxTimeoutSeconds: 60, ...requirement } as never],
    });
  // Every payment here is at most 5 USDC.
  const upTo = { amount: "5000000" };
  const evmEntry = {
    scheme: "exact",
    network: "eip155:84532",
    asset: BASE_USDC,
    amount: "5000000",
    payTo: EVM,
    extra: { name: "USDC", version: "2" },
  };
  const svmEntry = {
    scheme: "exact",
    network: DEVNET,
    asset: DEVNET_USDC,
    amount: "12000",
    payTo,
    extra: {
      feePayer,
      recentBlockhash: Keypair.generate().publicKey.toBase58(),
    },
  };

  /** Answers the scheme's one RPC read: the USDC mint, 6 decimals. */
  function mintRpc() {
    const mint = new Uint8Array(82);
    mint[44] = 6;
    mint[45] = 1;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_: unknown, init?: RequestInit) =>
        Response.json({
          jsonrpc: "2.0",
          id: JSON.parse(String(init?.body)).id,
          result: {
            context: { slot: 1 },
            value: {
              data: [Buffer.from(mint).toString("base64"), "base64"],
              executable: false,
              lamports: 1,
              owner: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
              rentEpoch: 0,
              space: 82,
            },
          },
        }),
      ),
    );
  }

  it("signs plain EIP-3009 against the asset, above $1, on the challenge's chain", async () => {
    const evm = evmWallet();
    await pay(createPaymentClient({ evm }, upTo), evmEntry);
    expect(evm.switchChain).toHaveBeenCalledWith(84532);
    const { typedData } = evm.signTypedData.mock.calls[0][0];
    expect(typedData).toMatchObject({
      primaryType: "TransferWithAuthorization",
      domain: { verifyingContract: BASE_USDC },
    });
  });

  it("signs a Circle Gateway entry against the GatewayWallet for its whole validity", async () => {
    const evm = evmWallet();
    const payload = await pay(createPaymentClient({ evm }, upTo), {
      ...evmEntry,
      network: "eip155:5042002",
      maxTimeoutSeconds: 300,
      extra: {
        name: "GatewayWalletBatched",
        version: "1",
        verifyingContract: GATEWAY,
        minValiditySeconds: 604800,
      },
    });
    const { typedData } = evm.signTypedData.mock.calls[0][0] as {
      typedData: {
        domain: { verifyingContract: string };
        message: { validBefore: bigint };
      };
    };
    expect(typedData.domain.verifyingContract.toLowerCase()).toBe(GATEWAY);
    expect(
      Number(typedData.message.validBefore) - Date.now() / 1000,
    ).toBeGreaterThan(604800);
    // The proof still names the challenge as served.
    expect(payload.accepted.asset).toBe(BASE_USDC);
  });

  it("pays Solana from a local key: the facilitator's fee slot open, the payer signed", async () => {
    mintRpc();
    try {
      const payload = await pay(
        createPaymentClient({ svm: solanaSigner(payer) }, upTo),
        svmEntry,
      );
      const tx = VersionedTransaction.deserialize(
        Buffer.from(
          (payload.payload as { transaction: string }).transaction,
          "base64",
        ),
      );
      const keys = tx.message.staticAccountKeys.map((key) => key.toBase58());
      expect(keys[0]).toBe(feePayer);
      expect(tx.signatures[0].every((byte) => byte === 0)).toBe(true);
      const index = keys.indexOf(payer.publicKey.toBase58());
      expect(
        nacl.sign.detached.verify(
          tx.message.serialize(),
          tx.signatures[index],
          payer.publicKey.toBytes(),
        ),
      ).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("refuses a wallet that changes the Solana payment before signing it", async () => {
    mintRpc();
    try {
      const local = solanaSigner(payer);
      const svm = {
        ...local,
        signTransaction: async ({
          transactionBase64,
        }: {
          transactionBase64: string;
        }) => {
          const tx = VersionedTransaction.deserialize(
            Buffer.from(transactionBase64, "base64"),
          );
          tx.message.recentBlockhash = Keypair.generate().publicKey.toBase58();
          tx.sign([payer]);
          return Buffer.from(tx.serialize()).toString("base64");
        },
      };
      await expect(pay(createPaymentClient({ svm }, upTo), svmEntry)).rejects.toThrow(
        "did not sign the payment",
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("pays the offer that fits the terms, whatever order they come in", async () => {
    const evm = evmWallet();
    const svm = { ...solanaSigner(payer), signTransaction: vi.fn() };
    const payload = await createPaymentClient(
      { evm, svm },
      { amount: "5000000", network: "eip155:84532" },
    )!.createPaymentPayload({
      x402Version: 2,
      resource: { url: PAID_URL },
      accepts: [
        { maxTimeoutSeconds: 60, ...svmEntry },
        { maxTimeoutSeconds: 60, ...evmEntry },
      ] as never,
    });
    expect(payload.accepted.network).toBe("eip155:84532");
    expect(svm.signTransaction).not.toHaveBeenCalled();
  });

  it("pays Solana only in that cluster's USDC, whatever the terms", async () => {
    const svm = { ...solanaSigner(payer), signTransaction: vi.fn() };
    await expect(
      pay(createPaymentClient({ svm }, upTo), {
        ...svmEntry,
        asset: Keypair.generate().publicKey.toBase58(),
      }),
    ).rejects.toThrow("Payment terms changed");
    expect(svm.signTransaction).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<PaymentTerms>, Record<string, unknown>]>([
    ["network", {}, { network: "eip155:8453" }],
    ["asset", {}, { asset: GATEWAY }],
    ["amount", {}, { amount: "5000001" }],
    ["payee", {}, { payTo: GATEWAY }],
  ])("refuses another %s before the wallet is asked", async (_, __, change) => {
    const evm = evmWallet();
    const terms = {
      amount: "5000000",
      network: "eip155:84532",
      asset: BASE_USDC.toLowerCase(),
      payTo: EVM,
    };
    await expect(
      pay(createPaymentClient({ evm }, terms), { ...evmEntry, ...change }),
    ).rejects.toThrow("Payment terms changed");
    expect(evm.signTypedData).not.toHaveBeenCalled();
  });
});
