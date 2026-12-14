"use client";

import {
  normalizeSolanaCluster,
  type WalletSolanaSignMessagePayload,
  type WalletSolanaSignPayload,
} from "@aomi-labs/client";
import {
  Connection as SolanaConnection,
  Transaction as SolanaTransaction,
  VersionedTransaction,
} from "@solana/web3.js";
import { DEFAULT_SVM_CLUSTER } from "@/wallet/catalog/svm-networks";
import type { AomiWalletKit } from "@/wallet/types";
import { requestSignature, signingFailure } from "./signing-errors";
import type { SafeSvmWalletState } from "./wallet-runtime";

export function decodeBase64(value: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(value, "base64"));
  }
  const bin = atob(value);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function encodeBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function deserializeSolanaTransaction(
  bytes: Uint8Array,
): VersionedTransaction | SolanaTransaction {
  try {
    return VersionedTransaction.deserialize(bytes);
  } catch {
    return SolanaTransaction.from(bytes);
  }
}

// A new account the transaction creates signs after the wallet.
function serializeSigned(
  signed: VersionedTransaction | SolanaTransaction | Uint8Array,
) {
  try {
    if (ArrayBuffer.isView(signed)) return encodeBase64(signed);
    return encodeBase64(
      signed instanceof VersionedTransaction
        ? signed.serialize()
        : signed.serialize({ requireAllSignatures: false }),
    );
  } catch (error) {
    throw signingFailure("serialize", error);
  }
}

// A v1 transaction opens with its version byte; legacy and v0 open with a
// signature count below 0x80. web3.js 1.x cannot decode v1.
const V1_PREFIX = 0x81;

// SIMD-0385 places the payer first among the trailing signature slots.
// A wallet can append guards, so locate those slots in the returned wire.
function v1Message(bytes: Uint8Array) {
  const signers = bytes[1];
  const addresses = bytes[41] ?? 0;
  const end = bytes.length - 64 * signers;
  if (
    bytes[0] !== V1_PREFIX ||
    !signers ||
    addresses < signers ||
    end < 42 + addresses * 32
  )
    throw signingFailure("signature");
  return bytes.subarray(0, end);
}

export function extractPayerSignature(
  signed: string,
  requested: string,
  purpose: "action" | "commit" = "action",
): string {
  try {
    const bytes = decodeBase64(signed);
    const original = decodeBase64(requested);
    let signature: Uint8Array | null;
    if (original[0] === V1_PREFIX || bytes[0] === V1_PREFIX) {
      const expected = v1Message(original);
      const returned = v1Message(bytes);
      const matches = (start: number, end: number) =>
        expected
          .subarray(start, end)
          .every((byte, i) => byte === returned[start + i]);
      if (expected[1] !== returned[1] || !matches(42, 42 + 32 * expected[1]))
        throw signingFailure("signers");
      if (!matches(8, 40)) throw signingFailure("blockhash");
      // Only Commit Service evaluates wallet edits (Lighthouse, bounded
      // compute changes) and verifies the signed message before broadcast.
      if (
        purpose === "action" &&
        (returned.length !== expected.length || !matches(0, expected.length))
      )
        throw signingFailure("message");
      signature = bytes.subarray(returned.length, returned.length + 64);
    } else {
      const tx = deserializeSolanaTransaction(bytes);
      signature =
        tx instanceof VersionedTransaction ? tx.signatures[0] : tx.signature;
    }
    if (!signature?.some((byte) => byte !== 0))
      throw new Error("Missing payer signature");
    return encodeBase64(signature);
  } catch (error) {
    throw signingFailure("signature", error);
  }
}

async function signV1(wallet: SafeSvmWalletState, txs: Uint8Array[]) {
  const sign = wallet.signV1Transactions;
  if (!sign) {
    throw new Error("The connected Solana wallet cannot sign v1 transactions.");
  }
  const signed = await requestSignature(() => sign(txs));
  if (signed.length !== txs.length) throw signingFailure("signature");
  return signed;
}

async function sendV1(
  wallet: SafeSvmWalletState,
  connection: SolanaConnection,
  bytes: Uint8Array,
) {
  const [signed] = await signV1(wallet, [bytes]);
  const signature = await connection.sendRawTransaction(signed);
  await confirmSubmittedTransaction(connection, signature);
  return { signature };
}

async function confirmSubmittedTransaction(
  connection: SolanaConnection,
  signature: string,
): Promise<void> {
  const confirmation = await connection.confirmTransaction(
    signature,
    "confirmed",
  );
  if (confirmation.value.err) {
    throw new Error(
      `Solana transaction ${signature} failed: ${JSON.stringify(confirmation.value.err)}`,
    );
  }
}

export function buildSvmTransactionMethods(
  wallet: SafeSvmWalletState,
  config: {
    rpcHttpUrl: string;
    rpcWsUrl?: string;
    preferDirectSend: boolean;
  },
): {
  signSolanaTransaction?: (
    payload: WalletSolanaSignPayload,
  ) => Promise<{ signedTx: string }>;
  signAllSolanaTransactions?: (
    payloads: WalletSolanaSignPayload[],
  ) => Promise<{ signedTx: string }[]>;
  signSolanaMessage?: (
    payload: WalletSolanaSignMessagePayload,
  ) => Promise<{ signature: string }>;
  sendSolanaTransaction?: (
    payload: WalletSolanaSignPayload,
  ) => Promise<{ signature: string; signedTx?: string }>;
  signAndSendSolanaTransaction?: (
    payload: WalletSolanaSignPayload,
  ) => Promise<{ signature: string; signedTx?: string }>;
  solanaRpcHttpUrl: string;
  solanaRpcWsUrl?: string;
} {
  const signTransaction = wallet.signTransaction;
  const signAllTransactions = wallet.signAllTransactions;
  const signMessage = wallet.signMessage;
  const sendTransaction = wallet.sendTransaction;
  const send = sendTransaction
    ? async (payload: WalletSolanaSignPayload) => {
        if (!payload.unsignedTx) {
          throw new Error("Missing unsigned_tx payload");
        }
        const connection = new SolanaConnection(config.rpcHttpUrl, "confirmed");
        const bytes = decodeBase64(payload.unsignedTx);
        if (bytes[0] === V1_PREFIX) return sendV1(wallet, connection, bytes);
        const tx = deserializeSolanaTransaction(bytes);
        const signature = await sendTransaction(tx, connection);
        await confirmSubmittedTransaction(connection, signature);
        return { signature };
      }
    : undefined;

  return {
    signSolanaTransaction: signTransaction
      ? async (payload: WalletSolanaSignPayload) => {
          if (!payload.unsignedTx) {
            throw new Error("Missing unsigned_tx payload");
          }
          const bytes = decodeBase64(payload.unsignedTx);
          if (bytes[0] === V1_PREFIX) {
            const [signed] = await signV1(wallet, [bytes]);
            return { signedTx: serializeSigned(signed) };
          }
          const tx = deserializeSolanaTransaction(bytes);
          return {
            signedTx: serializeSigned(
              await requestSignature(() => signTransaction(tx)),
            ),
          };
        }
      : undefined,
    signAllSolanaTransactions: signAllTransactions
      ? async (payloads: WalletSolanaSignPayload[]) => {
          const all = payloads.map((payload) => {
            if (!payload.unsignedTx) {
              throw new Error("Missing unsigned_tx payload");
            }
            return decodeBase64(payload.unsignedTx);
          });
          if (all.some((bytes) => bytes[0] === V1_PREFIX)) {
            const signed = await signV1(wallet, all);
            return signed.map((bytes) => ({
              signedTx: serializeSigned(bytes),
            }));
          }
          const transactions = all.map(deserializeSolanaTransaction);
          const signed = await requestSignature(() =>
            signAllTransactions(transactions),
          );
          return signed.map((tx) => ({ signedTx: serializeSigned(tx) }));
        }
      : undefined,
    signSolanaMessage: signMessage
      ? async (payload: WalletSolanaSignMessagePayload) => {
          if (payload.signer && payload.signer !== wallet.publicKey) {
            throw new Error("The requested Solana wallet is not connected.");
          }
          if (!payload.message) {
            throw new Error("Missing message payload");
          }
          const signature = await signMessage(decodeBase64(payload.message));
          return { signature: encodeBase64(signature) };
        }
      : undefined,
    sendSolanaTransaction: send,
    signAndSendSolanaTransaction: config.preferDirectSend ? send : undefined,
    solanaRpcHttpUrl: config.rpcHttpUrl,
    solanaRpcWsUrl: config.rpcWsUrl,
  };
}

type SolanaSender = Pick<
  AomiWalletKit,
  | "signAndSendSolanaTransaction"
  | "sendSolanaTransaction"
  | "signSolanaTransaction"
  | "solanaRpcHttpUrl"
  | "selectedSolanaNetwork"
>;

/** Whether this wallet can get a Solana transaction on chain at all. */
export function canSendSolana(kit: SolanaSender): boolean {
  return Boolean(
    kit.signAndSendSolanaTransaction ||
    kit.sendSolanaTransaction ||
    (kit.signSolanaTransaction && kit.solanaRpcHttpUrl),
  );
}

/**
 * Sign and send with the best path the wallet has: direct send, else sign
 * then broadcast. Only on the cluster the payload names: the wallet's RPC is
 * the selected network's.
 */
export async function sendSolana(
  kit: SolanaSender,
  payload: WalletSolanaSignPayload,
): Promise<{ signature: string; signedTx?: string }> {
  const here = kit.selectedSolanaNetwork?.cluster ?? DEFAULT_SVM_CLUSTER;
  if (payload.cluster && normalizeSolanaCluster(payload.cluster) !== here)
    throw new Error(
      `This transaction is for ${payload.cluster}, and your Solana wallet here is on ${here}. Nothing was sent.`,
    );
  if (kit.signAndSendSolanaTransaction) {
    return kit.signAndSendSolanaTransaction(payload);
  }
  if (kit.sendSolanaTransaction) return kit.sendSolanaTransaction(payload);
  if (kit.signSolanaTransaction && kit.solanaRpcHttpUrl) {
    const signed = await kit.signSolanaTransaction(payload);
    const connection = new SolanaConnection(kit.solanaRpcHttpUrl, "confirmed");
    const signature = await connection.sendRawTransaction(
      decodeBase64(signed.signedTx),
    );
    await confirmSubmittedTransaction(connection, signature);
    return { signature, signedTx: signed.signedTx };
  }
  throw new Error("Solana wallet provider is not ready");
}
