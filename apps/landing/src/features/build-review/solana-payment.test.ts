// @vitest-environment node
import { Keypair, VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { createBuildsApi, withPriceGuard, type BuildPreview } from "./build-review-api";
import { paymentClient, type PayingWallet } from "./pay-and-sign";

const MAINNET = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const DEVNET = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
const USDC = {
  [MAINNET]: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  [DEVNET]: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
};
const ID = "bld_0123456789abcdef0123456789abcdef";
const DIGEST = "cd".repeat(32);
const payer = Keypair.generate();
const payTo = Keypair.generate().publicKey.toBase58();
const feePayer = Keypair.generate().publicKey.toBase58();
const BLOCKHASH = Keypair.generate().publicKey.toBase58();

function build(network: string | null): BuildPreview {
  return {
    id: ID,
    chain: "solana",
    network,
    digest: DIGEST,
    state: "ready",
    expires_at: 2_000_000_000,
    txs: [{ summary: "Deposit" }],
    effects: null,
    fees: null,
    price: { asset: "USDC", amount_atomic: "12000" },
    policy: null,
    sender: payer.publicKey.toBase58(),
    review_url: "https://aomi.dev/b/x#y",
  };
}

/** A Solana wallet that signs locally with a throwaway key; nothing is sent. */
function wallet(): PayingWallet & { signSolanaTransaction: ReturnType<typeof vi.fn> } {
  return {
    identity: {
      status: "connected",
      isConnected: true,
      svmAddress: payer.publicKey.toBase58(),
    },
    solanaRpcHttpUrl: undefined,
    signSolanaTransaction: vi.fn(async ({ unsignedTx }) => {
      const tx = VersionedTransaction.deserialize(Buffer.from(unsignedTx!, "base64"));
      tx.sign([payer]);
      return { signedTx: Buffer.from(tx.serialize()).toString("base64") };
    }),
  } as never;
}

/** The Build API on a mocked server that challenges once on `network`. */
function api(network: string, amount = "12000") {
  const challenge = btoa(
    JSON.stringify({
      x402Version: 2,
      resource: { url: `https://api.test/v1/builds/${ID}/retrieve` },
      accepts: [
        {
          scheme: "exact",
          network,
          asset: USDC[network as keyof typeof USDC],
          amount,
          payTo,
          maxTimeoutSeconds: 60,
          extra: { feePayer, recentBlockhash: BLOCKHASH },
        },
      ],
    }),
  );
  const paid: string[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const signature = request.headers.get("payment-signature");
    if (!signature)
      return new Response(null, { status: 402, headers: { "payment-required": challenge } });
    paid.push(signature);
    return Response.json({ txs: [{ transaction: "AA==" }], receipt: { id: "r" } });
  });
  return {
    paid,
    api: createBuildsApi({
      apiBase: "https://api.test",
      link: { id: ID, cap: "rcap_abcdefgh" },
      fetchImpl,
    }),
  };
}

function retrieve(preview: BuildPreview, network: string, payer: PayingWallet, amount?: string) {
  const server = api(network, amount);
  const result = server.api.retrieve({
    digest: DIGEST,
    clientRequestId: "req",
    pay: () => withPriceGuard(paymentClient(preview, payer, undefined)!, preview.price),
  });
  return { result, paid: server.paid };
}

describe("Solana x402 on the review page", () => {
  it("pays a mainnet Build's mainnet challenge from the connected Solana wallet", async () => {
    const solana = wallet();
    const { result, paid } = retrieve(build(MAINNET), MAINNET, solana);
    await expect(result).resolves.toMatchObject({ txs: [{ transaction: "AA==" }] });
    expect(solana.signSolanaTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ cluster: MAINNET }),
    );
    const payload = JSON.parse(atob(paid[0]));
    expect(payload.accepted.network).toBe(MAINNET);
    const tx = VersionedTransaction.deserialize(
      Buffer.from(payload.payload.transaction, "base64"),
    );
    expect(tx.message.recentBlockhash).toBe(BLOCKHASH);
  });

  it("never signs a devnet challenge for a mainnet Build", async () => {
    const solana = wallet();
    const { result, paid } = retrieve(build(MAINNET), DEVNET, solana);
    await expect(result).rejects.toMatchObject({ code: "price_changed" });
    expect(solana.signSolanaTransaction).not.toHaveBeenCalled();
    expect(paid).toEqual([]);
  });

  it("refuses a challenge above the shown price before the wallet is asked", async () => {
    const solana = wallet();
    const { result } = retrieve(build(MAINNET), MAINNET, solana, "12001");
    await expect(result).rejects.toMatchObject({ code: "price_changed" });
    expect(solana.signSolanaTransaction).not.toHaveBeenCalled();
  });

  it("offers no Solana payment when the Build's cluster is unknown", () => {
    expect(paymentClient(build(null), wallet(), undefined)).toBeUndefined();
  });
});
