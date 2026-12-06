/**
 * x402 v2 `exact` payment on Solana, signed by the person's own wallet.
 *
 * The transaction is the one the x402 Solana `exact` scheme specifies: a v0
 * message whose fee payer is the facilitator (`extra.feePayer`), with a
 * compute-unit limit, a compute-unit price, one USDC `TransferChecked` from
 * the payer's associated token account to `payTo`'s, and a random memo. The
 * wallet adds only its own signature; the facilitator adds the fee payer's
 * and sends it.
 */
import type { x402Client } from "@x402/core/client";
import { x402Client as X402Client } from "@x402/core/client";
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";

export const SOLANA_MAINNET = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
export const SOLANA_DEVNET = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";

/** The USDC this page pays with on each cluster (SPL Token, 6 decimals). */
const USDC: Record<string, string> = {
  [SOLANA_MAINNET]: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  [SOLANA_DEVNET]: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
};
const USDC_DECIMALS = 6;
const PUBLIC_RPC: Record<string, string> = {
  [SOLANA_MAINNET]: "https://api.mainnet-beta.solana.com",
  [SOLANA_DEVNET]: "https://api.devnet.solana.com",
};
const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
/** The scheme's defaults, as `@x402/svm` sets them. */
const COMPUTE_UNIT_LIMIT = 20_000;
const COMPUTE_UNIT_PRICE_MICROLAMPORTS = 1;

export type SvmPaymentWallet = {
  /** The payer's public key. */
  address: string;
  /**
   * Sign a base64 unsigned transaction with this wallet only, without
   * sending it; returns the base64 transaction with its signature.
   */
  signTransaction(unsignedTx: string): Promise<string>;
  /** A recent blockhash on `network`. Defaults to its public RPC. */
  latestBlockhash?(network: string): Promise<string>;
};

/** What the payer agreed to: the payment network, amount and asset. */
export type SvmPaymentTerms = {
  network: string;
  /** Atomic USDC, at most. */
  amount: string;
};

type Requirements = {
  scheme: string;
  network: string;
  asset: string;
  amount?: string;
  payTo: string;
  extra?: Record<string, unknown>;
};

/** The x402 scheme client for Solana `exact`, for `x402Client.register`. */
export function createSvmPaymentScheme(
  wallet: SvmPaymentWallet,
  terms?: SvmPaymentTerms,
) {
  return {
    scheme: "exact",
    async createPaymentPayload(x402Version: number, requirements: Requirements) {
      const payment = svmPayment(wallet.address, requirements, terms);
      // The challenge's own blockhash when the facilitator names one.
      const given = requirements.extra?.recentBlockhash;
      const blockhash =
        typeof given === "string" && given
          ? given
          : await (wallet.latestBlockhash
              ? wallet.latestBlockhash(requirements.network)
              : publicBlockhash(requirements.network));
      const unsigned = svmPaymentTransaction(payment, blockhash);
      const signed = await wallet.signTransaction(
        bytesToBase64(unsigned.serialize()),
      );
      return {
        x402Version,
        payload: { transaction: checkSigned(unsigned, signed, payment.payer) },
      };
    },
  };
}

/**
 * `client` (or a new one) that also pays Solana `exact` challenges from
 * `wallet`. One client serves both families, so whichever network the
 * challenge offers is paid by the wallet for it.
 */
export function withSvmPayment(
  client: x402Client | undefined,
  wallet: SvmPaymentWallet,
  terms?: SvmPaymentTerms,
): x402Client {
  const paying = client ?? new X402Client();
  paying.register(
    "solana:*",
    createSvmPaymentScheme(wallet, terms) as Parameters<x402Client["register"]>[1],
  );
  return paying;
}

/** A checked Solana payment: who pays whom, how much, with which fee payer. */
export type SvmPayment = {
  network: string;
  payer: PublicKey;
  payTo: PublicKey;
  feePayer: PublicKey;
  mint: PublicKey;
  amount: bigint;
};

/**
 * Check the challenge before anything is signed: an exact cluster this
 * client knows, that cluster's USDC, a whole amount within the agreed terms,
 * and a facilitator fee payer that is neither the payer nor the merchant.
 */
export function svmPayment(
  payer: string,
  requirements: Requirements,
  terms?: SvmPaymentTerms,
): SvmPayment {
  const changed = (what: string) =>
    new Error(`Payment terms changed (${what}). Review the amount and network again.`);
  if (requirements.scheme !== "exact") throw changed("scheme");
  const mint = USDC[requirements.network];
  if (!mint) throw new Error(`Unsupported x402 Solana network: ${requirements.network}`);
  if (terms && requirements.network !== terms.network) throw changed("network");
  if (requirements.asset !== mint) throw changed("asset");
  const amount = requirements.amount ?? "";
  if (!/^\d+$/.test(amount) || BigInt(amount) === BigInt(0)) throw changed("amount");
  if (terms && BigInt(amount) > BigInt(terms.amount)) throw changed("amount");
  const key = (value: unknown, what: string) => {
    try {
      return new PublicKey(String(value));
    } catch {
      throw changed(what);
    }
  };
  const payerKey = key(payer, "payer");
  const payTo = key(requirements.payTo, "payTo");
  const feePayer = key(requirements.extra?.feePayer, "feePayer");
  if (feePayer.equals(payerKey) || feePayer.equals(payTo)) throw changed("feePayer");
  return {
    network: requirements.network,
    payer: payerKey,
    payTo,
    feePayer,
    mint: new PublicKey(mint),
    amount: BigInt(amount),
  };
}

/** The unsigned transaction the `exact` scheme specifies for `payment`. */
export function svmPaymentTransaction(
  payment: SvmPayment,
  blockhash: string,
  memo: string = randomMemo(),
): VersionedTransaction {
  const ata = (owner: PublicKey) =>
    PublicKey.findProgramAddressSync(
      [owner.toBuffer(), TOKEN_PROGRAM.toBuffer(), payment.mint.toBuffer()],
      ATA_PROGRAM,
    )[0];
  const data = new Uint8Array(10);
  data[0] = 12; // TransferChecked
  new DataView(data.buffer).setBigUint64(1, payment.amount, true);
  data[9] = USDC_DECIMALS;
  const transfer = new TransactionInstruction({
    programId: TOKEN_PROGRAM,
    keys: [
      { pubkey: ata(payment.payer), isSigner: false, isWritable: true },
      { pubkey: payment.mint, isSigner: false, isWritable: false },
      { pubkey: ata(payment.payTo), isSigner: false, isWritable: true },
      { pubkey: payment.payer, isSigner: true, isWritable: false },
    ],
    data: Buffer.from(data),
  });
  const message = new TransactionMessage({
    payerKey: payment.feePayer,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNIT_LIMIT }),
      ComputeBudgetProgram.setComputeUnitPrice({
        microLamports: COMPUTE_UNIT_PRICE_MICROLAMPORTS,
      }),
      transfer,
      new TransactionInstruction({
        programId: MEMO_PROGRAM,
        keys: [],
        data: Buffer.from(new TextEncoder().encode(memo)),
      }),
    ],
  }).compileToV0Message();
  return new VersionedTransaction(message);
}

/**
 * The wallet's answer, accepted only when it is the same message with the
 * payer's signature added: a wallet that changed the transaction, or did
 * not sign it, pays nothing.
 */
function checkSigned(
  unsigned: VersionedTransaction,
  signed: string,
  payer: PublicKey,
): string {
  let transaction: VersionedTransaction;
  try {
    transaction = VersionedTransaction.deserialize(base64ToBytes(signed));
  } catch {
    throw new Error("The wallet returned a payment transaction this page can't read.");
  }
  const same = (a: Uint8Array, b: Uint8Array) =>
    a.length === b.length && a.every((byte, index) => byte === b[index]);
  if (!same(transaction.message.serialize(), unsigned.message.serialize()))
    throw new Error("The wallet changed the payment transaction.");
  const index = transaction.message.staticAccountKeys.findIndex((key) =>
    key.equals(payer),
  );
  const signature = transaction.signatures[index];
  if (index < 0 || !signature || signature.every((byte) => byte === 0))
    throw new Error("The wallet did not sign the payment.");
  return bytesToBase64(transaction.serialize());
}

async function publicBlockhash(network: string): Promise<string> {
  const url = PUBLIC_RPC[network];
  if (!url) throw new Error(`Unsupported x402 Solana network: ${network}`);
  return (await new Connection(url, "confirmed").getLatestBlockhash()).blockhash;
}

/** A Solana RPC's latest blockhash, for `SvmPaymentWallet.latestBlockhash`. */
export async function rpcBlockhash(url: string): Promise<string> {
  return (await new Connection(url, "confirmed").getLatestBlockhash()).blockhash;
}

function randomMemo(): string {
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}
