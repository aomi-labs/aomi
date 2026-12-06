import { x402Client } from "@x402/core/client";
import type {
  PaymentRequirements,
  SchemeNetworkClient,
} from "@x402/core/types";
import {
  clusterApiUrl,
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import type { SvmWallet } from "./wallet/types";

const USDC: Record<
  string,
  { mint: string; cluster: "mainnet-beta" | "devnet" }
> = {
  "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp": {
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    cluster: "mainnet-beta",
  },
  "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1": {
    mint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
    cluster: "devnet",
  },
};
const TOKEN_PROGRAM = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
);

/**
 * The x402 `exact` scheme on Solana, signed by the person's own wallet. The
 * facilitator (`extra.feePayer`) pays the fee, adds its signature and sends
 * the transaction, so the wallet must sign exactly the message built here.
 */
class SvmPaymentScheme implements SchemeNetworkClient {
  readonly scheme = "exact";

  constructor(
    private readonly wallet: Required<
      Pick<SvmWallet, "address" | "signTransaction">
    >,
    /** What the payer agreed to: `amount` is atomic USDC, at most. */
    private readonly terms: {
      network: string;
      amount: string;
      rpcUrl?: string;
    },
  ) {}

  async createPaymentPayload(
    x402Version: number,
    requirements: PaymentRequirements,
  ) {
    const { network, extra } = requirements;
    const changed = (what: string) =>
      new Error(
        `Payment terms changed (${what}). Review the amount and network again.`,
      );
    if (requirements.scheme !== "exact") throw changed("scheme");
    const usdc = USDC[network];
    if (!usdc) throw new Error(`Unsupported x402 Solana network: ${network}`);
    // A devnet challenge must never pay for a mainnet Build.
    if (network !== this.terms.network) throw changed("network");
    if (requirements.asset !== usdc.mint) throw changed("asset");
    const amount = /^\d+$/.test(requirements.amount)
      ? BigInt(requirements.amount)
      : BigInt(0);
    if (amount === BigInt(0) || amount > BigInt(this.terms.amount))
      throw changed("amount");
    const key = (value: unknown, what: string) => {
      try {
        return new PublicKey(String(value));
      } catch {
        throw changed(what);
      }
    };
    const payer = key(this.wallet.address, "payer");
    const payTo = key(requirements.payTo, "payTo");
    const feePayer = key(extra?.feePayer, "feePayer");
    if (feePayer.equals(payer) || feePayer.equals(payTo))
      throw changed("feePayer");

    const mint = new PublicKey(usdc.mint);
    const ata = (owner: PublicKey) =>
      PublicKey.findProgramAddressSync(
        [owner.toBuffer(), TOKEN_PROGRAM.toBuffer(), mint.toBuffer()],
        new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"),
      )[0];
    // SPL Token `TransferChecked`: tag 12, u64 amount, USDC's 6 decimals.
    const data = Buffer.alloc(10);
    data[0] = 12;
    data.writeBigUInt64LE(amount, 1);
    data[9] = 6;
    const recentBlockhash =
      typeof extra?.recentBlockhash === "string" && extra.recentBlockhash
        ? extra.recentBlockhash
        : (
            await new Connection(
              this.terms.rpcUrl ?? clusterApiUrl(usdc.cluster),
              "confirmed",
            ).getLatestBlockhash()
          ).blockhash;
    const unsigned = new VersionedTransaction(
      new TransactionMessage({
        payerKey: feePayer,
        recentBlockhash,
        instructions: [
          // The scheme's compute budget, as `@x402/svm` sets it.
          ComputeBudgetProgram.setComputeUnitLimit({ units: 20_000 }),
          ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1 }),
          new TransactionInstruction({
            programId: TOKEN_PROGRAM,
            keys: [
              { pubkey: ata(payer), isSigner: false, isWritable: true },
              { pubkey: mint, isSigner: false, isWritable: false },
              { pubkey: ata(payTo), isSigner: false, isWritable: true },
              { pubkey: payer, isSigner: true, isWritable: false },
            ],
            data,
          }),
          // A random memo keeps two equal payments from sharing a signature.
          new TransactionInstruction({
            programId: new PublicKey(
              "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
            ),
            keys: [],
            data: Buffer.from(
              Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString(
                "hex",
              ),
            ),
          }),
        ],
      }).compileToV0Message(),
    );

    const reply = await this.wallet.signTransaction({
      transactionBase64: Buffer.from(unsigned.serialize()).toString("base64"),
      cluster: network,
    });
    let signed: VersionedTransaction | undefined;
    try {
      signed = VersionedTransaction.deserialize(
        Buffer.from(
          typeof reply === "string" ? reply : (reply.signedTransaction ?? ""),
          "base64",
        ),
      );
    } catch {
      signed = undefined;
    }
    // Only the same message with the payer's signature added is sent: a
    // wallet that changed the transaction, or did not sign it, pays nothing.
    const index = unsigned.message.staticAccountKeys.findIndex((k) =>
      k.equals(payer),
    );
    const signature = signed?.signatures[index];
    if (
      !signed ||
      !Buffer.from(signed.message.serialize()).equals(
        Buffer.from(unsigned.message.serialize()),
      ) ||
      !signature?.some((byte) => byte !== 0)
    )
      throw new Error("The wallet did not sign the payment this page built.");
    return {
      x402Version,
      payload: {
        transaction: Buffer.from(signed.serialize()).toString("base64"),
      },
    };
  }
}

/** `client` (or a new one) that also pays Solana `exact` challenges from `wallet`. */
export function withSvmPayment(
  client: x402Client | undefined,
  ...scheme: ConstructorParameters<typeof SvmPaymentScheme>
): x402Client {
  return (client ?? new x402Client()).register(
    "solana:*",
    new SvmPaymentScheme(...scheme),
  );
}
