// @vitest-environment node
import { createPaymentClient, type SvmWallet } from "@aomi-labs/client";
import { Keypair, VersionedTransaction } from "@solana/web3.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createBuildsApi, type BuildPreview } from "./build-review-api";
import { paymentTerms } from "./pay-and-sign";

const MAINNET = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
const DEVNET = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
const MAINNET_USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const DEVNET_USDC = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const ID = "bld_0123456789abcdef0123456789abcdef";
const payer = Keypair.generate();
const build = {
  id: ID,
  chain: "solana",
  network: MAINNET,
  digest: "cd".repeat(32),
  price: { asset: "USDC", amount_atomic: "12000" },
} as BuildPreview;
const challenge = {
  scheme: "exact",
  network: MAINNET,
  asset: MAINNET_USDC,
  amount: "12000",
  payTo: Keypair.generate().publicKey.toBase58(),
  maxTimeoutSeconds: 60,
  extra: {
    feePayer: Keypair.generate().publicKey.toBase58(),
    recentBlockhash: Keypair.generate().publicKey.toBase58(),
  },
};

/** A Solana wallet that signs with a throwaway key; `tamper` edits the tx first. */
function wallet(tamper?: (tx: VersionedTransaction) => void) {
  return {
    address: payer.publicKey.toBase58(),
    signTransaction: vi.fn(
      async ({ transactionBase64 }: { transactionBase64: string }) => {
        const tx = VersionedTransaction.deserialize(
          Buffer.from(transactionBase64, "base64"),
        );
        tamper?.(tx);
        tx.sign([payer]);
        return Buffer.from(tx.serialize()).toString("base64");
      },
    ),
  } satisfies SvmWallet;
}

/** Retrieve the Build from a server that challenges once with `change`. */
async function retrieve(
  solana: ReturnType<typeof wallet>,
  change: Partial<typeof challenge>,
) {
  const header = btoa(
    JSON.stringify({
      x402Version: 2,
      resource: { url: `https://api.test/v1/builds/${ID}/retrieve` },
      accepts: [{ ...challenge, ...change }],
    }),
  );
  const paid: string[] = [];
  const result = createBuildsApi({
    apiBase: "https://api.test",
    link: { id: ID, cap: "rcap_abcdefgh" },
    fetchImpl: async (input, init) => {
      const signature = new Request(input, init).headers.get(
        "payment-signature",
      );
      if (!signature)
        return new Response(null, {
          status: 402,
          headers: { "payment-required": header },
        });
      paid.push(signature);
      return Response.json({ txs: [], receipt: {} });
    },
  }).retrieve({
    digest: build.digest,
    clientRequestId: "req",
    pay: () => createPaymentClient({ svm: solana }, paymentTerms(build))!,
  });
  return { result: await result.catch((error) => error), paid };
}

describe("paying a Solana Build from the review page", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [
      "a devnet challenge for a mainnet Build",
      { network: DEVNET, asset: DEVNET_USDC },
    ],
    ["another mint", { asset: Keypair.generate().publicKey.toBase58() }],
    ["more than the price shown", { amount: "12001" }],
  ])("refuses %s before the wallet is asked", async (_, change) => {
    const solana = wallet();
    const { result, paid } = await retrieve(solana, change);
    expect(result).toMatchObject({ code: "price_changed" });
    expect(solana.signTransaction).not.toHaveBeenCalled();
    expect(paid).toEqual([]);
  });

  it("sends nothing when the wallet signs a changed payment", async () => {
    // The scheme's one RPC read: the USDC mint, 6 decimals.
    const mint = new Uint8Array(82);
    mint.set([6, 1], 44);
    vi.stubGlobal("fetch", async (_: unknown, init?: RequestInit) =>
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
    );
    const { result, paid } = await retrieve(
      wallet((tx) => {
        tx.message.recentBlockhash = Keypair.generate().publicKey.toBase58();
      }),
      {},
    );
    expect(result).toMatchObject({ code: "payment_signature_invalid" });
    expect(paid).toEqual([]);
  });
});
