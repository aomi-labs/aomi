// @vitest-environment node
import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  VersionedTransaction,
} from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";

import { wrapFetchWithPaymentChallenges } from "./payment";
import {
  SOLANA_DEVNET,
  SOLANA_MAINNET,
  svmPayment,
  svmPaymentTransaction,
  withSvmPayment,
  type SvmPaymentWallet,
} from "./payment-svm";

const PAID_URL = "https://unit.test/paid";
const MAINNET_USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const DEVNET_USDC = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const BLOCKHASH = Keypair.generate().publicKey.toBase58();
const payer = Keypair.generate();
const payTo = Keypair.generate().publicKey.toBase58();
const feePayer = Keypair.generate().publicKey.toBase58();

function requirements(overrides: Record<string, unknown> = {}) {
  return {
    scheme: "exact",
    network: SOLANA_MAINNET,
    asset: MAINNET_USDC,
    amount: "250000",
    payTo,
    maxTimeoutSeconds: 60,
    extra: { feePayer },
    ...overrides,
  };
}

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const fromBase64 = (value: string) => new Uint8Array(Buffer.from(value, "base64"));

/** A wallet that signs locally with a throwaway key: nothing leaves the test. */
function wallet(sign?: (tx: VersionedTransaction) => VersionedTransaction): SvmPaymentWallet {
  return {
    address: payer.publicKey.toBase58(),
    latestBlockhash: vi.fn(async () => BLOCKHASH),
    signTransaction: vi.fn(async (unsigned: string) => {
      const tx = VersionedTransaction.deserialize(fromBase64(unsigned));
      if (sign) return toBase64(sign(tx).serialize());
      tx.sign([payer]);
      return toBase64(tx.serialize());
    }),
  };
}

describe("svmPayment", () => {
  it("accepts the Build's own cluster, its USDC and the agreed amount", () => {
    const payment = svmPayment(payer.publicKey.toBase58(), requirements(), {
      network: SOLANA_MAINNET,
      amount: "250000",
    });
    expect(payment.amount).toBe(250000n);
    expect(payment.mint.toBase58()).toBe(MAINNET_USDC);
  });

  it("refuses a devnet challenge for a mainnet Build", () => {
    expect(() =>
      svmPayment(
        payer.publicKey.toBase58(),
        requirements({ network: SOLANA_DEVNET, asset: DEVNET_USDC }),
        { network: SOLANA_MAINNET, amount: "250000" },
      ),
    ).toThrow(/network/);
  });

  it("refuses an unknown cluster, the wrong mint, a higher amount and a self fee payer", () => {
    const address = payer.publicKey.toBase58();
    const terms = { network: SOLANA_MAINNET, amount: "250000" };
    expect(() =>
      svmPayment(address, requirements({ network: "solana:testnet" }), terms),
    ).toThrow(/Unsupported/);
    expect(() =>
      svmPayment(address, requirements({ asset: DEVNET_USDC }), terms),
    ).toThrow(/asset/);
    expect(() =>
      svmPayment(address, requirements({ amount: "250001" }), terms),
    ).toThrow(/amount/);
    expect(() =>
      svmPayment(address, requirements({ amount: "0" }), terms),
    ).toThrow(/amount/);
    expect(() =>
      svmPayment(address, requirements({ extra: { feePayer: address } }), terms),
    ).toThrow(/feePayer/);
    expect(() =>
      svmPayment(address, requirements({ extra: {} }), terms),
    ).toThrow(/feePayer/);
  });
});

describe("svmPaymentTransaction", () => {
  it("lays out the exact scheme's v0 transaction", () => {
    const payment = svmPayment(payer.publicKey.toBase58(), requirements());
    const tx = svmPaymentTransaction(payment, BLOCKHASH, "nonce");
    const message = tx.message;
    const keys = message.staticAccountKeys;
    expect(message.version).toBe(0);
    expect(keys[0].toBase58()).toBe(feePayer);
    expect(message.header.numRequiredSignatures).toBe(2);
    expect(message.recentBlockhash).toBe(BLOCKHASH);
    const programs = message.compiledInstructions.map((ix) =>
      keys[ix.programIdIndex].toBase58(),
    );
    expect(programs).toEqual([
      ComputeBudgetProgram.programId.toBase58(),
      ComputeBudgetProgram.programId.toBase58(),
      "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
      "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
    ]);
    const transfer = message.compiledInstructions[2];
    expect(Array.from(transfer.data)).toEqual([12, 0x90, 0xd0, 0x03, 0, 0, 0, 0, 0, 6]);
    const ata = (owner: string) =>
      PublicKey.findProgramAddressSync(
        [
          new PublicKey(owner).toBuffer(),
          new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA").toBuffer(),
          new PublicKey(MAINNET_USDC).toBuffer(),
        ],
        new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"),
      )[0].toBase58();
    expect(transfer.accountKeyIndexes.map((index) => keys[index].toBase58())).toEqual([
      ata(payer.publicKey.toBase58()),
      MAINNET_USDC,
      ata(payTo),
      payer.publicKey.toBase58(),
    ]);
    expect(new TextDecoder().decode(message.compiledInstructions[3].data)).toBe("nonce");
  });
});

describe("withSvmPayment", () => {
  function paid(client: ReturnType<typeof withSvmPayment>, accepts: unknown[]) {
    const challenge = () =>
      new Response(null, {
        status: 402,
        headers: {
          "payment-required": btoa(
            JSON.stringify({ x402Version: 2, resource: { url: PAID_URL }, accepts }),
          ),
        },
      });
    const sent: Request[] = [];
    const upstream = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      sent.push(request);
      return request.headers.has("payment-signature")
        ? Response.json({ ok: true })
        : challenge();
    });
    return { fetch: wrapFetchWithPaymentChallenges(upstream, client), sent };
  }

  it("signs the Build's Solana challenge and sends it as the payment header", async () => {
    const signer = wallet();
    const client = withSvmPayment(undefined, signer, {
      network: SOLANA_MAINNET,
      amount: "250000",
    });
    const { fetch, sent } = paid(client, [requirements()]);

    const response = await fetch(PAID_URL);

    expect(response.status).toBe(200);
    expect(signer.signTransaction).toHaveBeenCalledTimes(1);
    const header = sent.at(-1)!.headers.get("payment-signature")!;
    const payload = JSON.parse(atob(header));
    expect(payload.x402Version).toBe(2);
    expect(payload.accepted.network).toBe(SOLANA_MAINNET);
    const tx = VersionedTransaction.deserialize(fromBase64(payload.payload.transaction));
    // The payer signed; the facilitator's fee-payer slot is left for it.
    expect(tx.signatures[1].some((byte) => byte !== 0)).toBe(true);
    expect(tx.signatures[0].every((byte) => byte === 0)).toBe(true);
  });

  it("never signs a devnet challenge for a mainnet Build", async () => {
    const signer = wallet();
    const client = withSvmPayment(undefined, signer, {
      network: SOLANA_MAINNET,
      amount: "250000",
    });
    const { fetch } = paid(client, [
      requirements({ network: SOLANA_DEVNET, asset: DEVNET_USDC }),
    ]);

    await expect(fetch(PAID_URL)).rejects.toThrow(/network/);
    expect(signer.signTransaction).not.toHaveBeenCalled();
  });

  it("refuses a wallet that changed the transaction or did not sign it", async () => {
    const terms = { network: SOLANA_MAINNET, amount: "250000" };
    const unsigned = withSvmPayment(undefined, wallet((tx) => tx), terms);
    await expect(paid(unsigned, [requirements()]).fetch(PAID_URL)).rejects.toThrow(
      /did not sign/,
    );
    const swapped = withSvmPayment(
      undefined,
      wallet(() => {
        const other = svmPaymentTransaction(
          svmPayment(payer.publicKey.toBase58(), requirements({ amount: "1" })),
          BLOCKHASH,
        );
        other.sign([payer]);
        return other;
      }),
      terms,
    );
    await expect(paid(swapped, [requirements()]).fetch(PAID_URL)).rejects.toThrow(
      /changed the payment/,
    );
  });
});
