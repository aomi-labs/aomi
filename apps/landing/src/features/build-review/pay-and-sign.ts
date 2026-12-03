import type { AomiWalletKit } from "@aomi-labs/widget/host-composition";
import {
  evmChainId,
  isEvmTx,
  isSolana,
  isSvmTx,
  ReviewError,
  type BuildPreview,
  type BuildsApi,
  type PaymentClient,
} from "./build-review-api";
import type { SentTx } from "./build-review-view";

export type ReviewWallet = Pick<
  AomiWalletKit,
  | "identity"
  | "switchChain"
  | "sendTransaction"
  | "waitForEvmReceipt"
  | "signAndSendSolanaTransaction"
  | "sendSolanaTransaction"
>;

export type PayPhase =
  | { kind: "paying" }
  | { kind: "signing"; index: number; total: number };

/** Whether the connected wallet can sign this Build's chain. */
export function walletReady(
  build: BuildPreview,
  wallet: ReviewWallet,
): boolean {
  return isSolana(build.chain)
    ? Boolean(wallet.identity.svmAddress)
    : Boolean(wallet.identity.address);
}

/**
 * Retrieve the Build (paying the x402 challenge when the API asks), then send
 * each unsigned transaction with the person's wallet, in order. Transactions
 * in `alreadySent` are skipped, so a second attempt never sends one twice.
 */
export async function payAndSign(input: {
  api: BuildsApi;
  build: BuildPreview;
  wallet: ReviewWallet;
  clientRequestId: string;
  pay: () => PaymentClient;
  alreadySent: readonly SentTx[];
  explorer: (hash: string) => string | undefined;
  onPhase: (phase: PayPhase) => void;
  onSent: (tx: SentTx) => void;
}): Promise<void> {
  const { build, wallet } = input;
  input.onPhase({ kind: "paying" });
  const { txs } = await input.api.retrieve({
    digest: build.digest,
    clientRequestId: input.clientRequestId,
    pay: input.pay,
  });
  const chainId = evmChainId(build.chain);
  const solana = isSolana(build.chain);

  for (const [index, tx] of txs.entries()) {
    if (input.alreadySent.some((sent) => sent.index === index)) continue;
    input.onPhase({ kind: "signing", index, total: txs.length });
    const description = build.txs[index]?.summary;
    let hash: string;
    if (chainId !== null && isEvmTx(tx)) {
      if (!wallet.sendTransaction) throw walletMissing("EVM");
      if (wallet.identity.chainId !== chainId && wallet.switchChain)
        await wallet.switchChain(chainId);
      const result = await walletCall(() =>
        wallet.sendTransaction!(
          {
            to: tx.to,
            value: tx.value ?? "0",
            data: tx.data,
            chainId,
            // The exact retrieved transaction, never re-wrapped in a smart account.
            aaPreference: "none",
          },
          { chainIdAlreadySelected: chainId },
        ),
      );
      hash = result.txHash;
      input.onSent({ index, hash, href: input.explorer(hash) });
      const receipt = await wallet.waitForEvmReceipt?.({ chainId, hash });
      if (receipt?.status === "reverted")
        throw new ReviewError({
          code: "tx_reverted",
          reason: `Transaction ${index + 1} reverted on chain.`,
          fix: "The later transactions were not sent. Check the transaction in the explorer before trying again.",
        });
    } else if (solana && isSvmTx(tx)) {
      const send =
        wallet.signAndSendSolanaTransaction ?? wallet.sendSolanaTransaction;
      if (!send) throw walletMissing("Solana");
      const result = await walletCall(() =>
        send({
          unsignedTx: tx.transaction,
          cluster: "solana:mainnet",
          description,
        }),
      );
      hash = result.signature;
      input.onSent({ index, hash, href: input.explorer(hash) });
    } else {
      throw new ReviewError({
        code: "invalid_response",
        reason: `Transaction ${index + 1} doesn't match this Build's chain.`,
        fix: "Nothing more was sent. Ask for a new Build.",
      });
    }
  }
}

function walletMissing(family: string): ReviewError {
  return new ReviewError({
    code: "wallet_cannot_send",
    reason: `The connected wallet can't send ${family} transactions.`,
    fix: `Connect a ${family} wallet, then choose Pay and sign again.`,
    retryable: true,
  });
}

async function walletCall<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/user rejected|denied|rejected the request|cancel/i.test(message))
      throw new ReviewError({
        code: "signature_rejected",
        reason: "The transaction was declined in your wallet.",
        fix: "Choose Pay and sign again to continue. You won't pay twice.",
        retryable: true,
      });
    throw new ReviewError({
      code: "wallet_error",
      reason: "Your wallet couldn't send the transaction.",
      fix: "Check the wallet's network and balance, then choose Pay and sign again. You won't pay twice.",
      retryable: true,
    });
  }
}
