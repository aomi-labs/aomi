// @vitest-environment node
import { Keypair, VersionedTransaction } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import {
  createBuildsApi,
  withPriceGuard,
  type BuildPreview,
} from "./build-review-api";
import { paymentClient } from "./pay-and-sign";

const MAINNET = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const DEVNET = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
const USDC = {
  [MAINNET]: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  [DEVNET]: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
};
const ID = "bld_0123456789abcdef0123456789abcdef";
const DIGEST = "cd".repeat(32);
const payer = Keypair.generate();
const BLOCKHASH = Keypair.generate().publicKey.toBase58();
const build = {
  id: ID,
  chain: "solana",
  network: MAINNET,
  digest: DIGEST,
  price: { asset: "USDC", amount_atomic: "12000" },
} as BuildPreview;

/** A wallet that signs locally with a throwaway key; `tamper` edits its reply. */
function wallet(tamper?: (tx: VersionedTransaction) => void) {
  const signSolanaTransaction = vi.fn(
    async ({ unsignedTx }: { unsignedTx?: string }) => {
      const tx = VersionedTransaction.deserialize(
        Buffer.from(unsignedTx!, "base64"),
      );
      if (tamper) tamper(tx);
      else tx.sign([payer]);
      return { signedTx: Buffer.from(tx.serialize()).toString("base64") };
    },
  );
  return {
    signSolanaTransaction,
    identity: {
      status: "connected",
      isConnected: true,
      svmAddress: payer.publicKey.toBase58(),
    },
  } as never as Parameters<typeof paymentClient>[1] & {
    signSolanaTransaction: typeof signSolanaTransaction;
  };
}

/** Retrieve against a server that challenges once on `network`. */
function retrieve(
  solana: ReturnType<typeof wallet>,
  network: string,
  amount = "12000",
) {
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
          payTo: Keypair.generate().publicKey.toBase58(),
          maxTimeoutSeconds: 60,
          extra: {
            feePayer: Keypair.generate().publicKey.toBase58(),
            recentBlockhash: BLOCKHASH,
          },
        },
      ],
    }),
  );
  const paid: string[] = [];
  const fetchImpl = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const signature = new Request(input, init).headers.get(
        "payment-signature",
      );
      if (!signature)
        return new Response(null, {
          status: 402,
          headers: { "payment-required": challenge },
        });
      paid.push(signature);
      return Response.json({
        txs: [{ transaction: "AA==" }],
        receipt: { id: "r" },
      });
    },
  );
  const result = createBuildsApi({
    apiBase: "https://api.test",
    link: { id: ID, cap: "rcap_abcdefgh" },
    fetchImpl,
  }).retrieve({
    digest: DIGEST,
    clientRequestId: "req",
    pay: () =>
      withPriceGuard(paymentClient(build, solana, undefined)!, build.price),
  });
  return { result, paid };
}

describe("Solana x402 on the review page", () => {
  it("pays the Build's own challenge with the payer's signature in the header", async () => {
    const solana = wallet();
    const { result, paid } = retrieve(solana, MAINNET);
    await expect(result).resolves.toMatchObject({
      txs: [{ transaction: "AA==" }],
    });
    const payload = JSON.parse(atob(paid[0]));
    expect(payload.accepted.network).toBe(MAINNET);
    const tx = VersionedTransaction.deserialize(
      Buffer.from(payload.payload.transaction, "base64"),
    );
    // The payer signed; the facilitator's fee-payer slot is left for it.
    expect(tx.signatures[1].some((byte) => byte !== 0)).toBe(true);
    expect(tx.signatures[0].every((byte) => byte === 0)).toBe(true);
  });

  it("never signs a devnet challenge for a mainnet Build", async () => {
    const solana = wallet();
    const { result, paid } = retrieve(solana, DEVNET);
    await expect(result).rejects.toMatchObject({ code: "price_changed" });
    expect(solana.signSolanaTransaction).not.toHaveBeenCalled();
    expect(paid).toEqual([]);
  });

  it("refuses a challenge above the shown price before the wallet is asked", async () => {
    const solana = wallet();
    const { result } = retrieve(solana, MAINNET, "12001");
    await expect(result).rejects.toMatchObject({ code: "price_changed" });
    expect(solana.signSolanaTransaction).not.toHaveBeenCalled();
  });

  it("refuses a wallet reply that is unsigned or signs a changed transaction", async () => {
    const unsigned = retrieve(
      wallet(() => {}),
      MAINNET,
    );
    await expect(unsigned.result).rejects.toMatchObject({
      code: "payment_signature_invalid",
    });
    const tampered = retrieve(
      wallet((tx) => {
        tx.message.recentBlockhash = Keypair.generate().publicKey.toBase58();
        tx.sign([payer]);
      }),
      MAINNET,
    );
    await expect(tampered.result).rejects.toMatchObject({
      code: "payment_signature_invalid",
    });
    expect([...unsigned.paid, ...tampered.paid]).toEqual([]);
  });
});
