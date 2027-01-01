"use client";

import { useMemo, useSyncExternalStore } from "react";
import {
  batchRevision,
  subscribeBatchAvailability,
} from "./runtime/evm/capability-probe";
import { Connection as SolanaConnection } from "@solana/web3.js";
import {
  normalizeSolanaCluster,
  parseChainId,
  walletCapabilities,
  commitCapabilities,
  type CommitCapabilities,
  type CommitRecoveryRecord,
  type CommitRecoveryStore,
  type ActionCapabilities,
  type EvmWallet,
  type SvmWallet,
  type WalletSolanaSignPayload,
  type WalletTxPayload,
} from "@aomi-labs/client";

import { useWidgetStorage } from "@/lib/widget-storage";
import type { ScopedStorage } from "@aomi-labs/client";
import { useAomiWalletKit } from "./context";
import { agentFamilies } from "./composer/wallet-state";
import {
  canSendSolana,
  sendSolana,
  decodeBase64,
  extractPayerSignature,
} from "./runtime/svm/transactions";
import { createPublicClient, http } from "viem";

export function useCommitRecovery() {
  const storage = useWidgetStorage();
  return useMemo(() => browserCommitRecoveryStore(storage), [storage]);
}

export function useCommitCapabilities(): CommitCapabilities {
  // A refusal and its expiry change the transport without changing wallets.
  useSyncExternalStore(
    subscribeBatchAvailability,
    batchRevision,
    batchRevision,
  );
  const wallet = useAomiWalletKit();
  const recovery = useCommitRecovery();
  return useMemo(
    () => commitCapabilities(localWallets(wallet, "commit"), recovery),
    [wallet, recovery],
  );
}

/**
 * The wallets this browser signs with. A family whose operating wallet is an
 * agent wallet is left out: the server signs for it under its rule.
 */
function localWallets(
  wallet: ReturnType<typeof useAomiWalletKit>,
  purpose: "commit" | "action",
) {
  const agents = agentFamilies(wallet.wallets);
  return {
    ...(wallet.identity.address && !agents.has("evm")
      ? { evm: evmWallet(wallet) }
      : {}),
    ...(wallet.identity.svmAddress && !agents.has("svm")
      ? { svm: svmWallet(wallet, purpose) }
      : {}),
  };
}

function browserCommitRecoveryStore(
  storage: ScopedStorage,
): CommitRecoveryStore | undefined {
  if (typeof window === "undefined") return undefined;
  const key = (threadId: string, commitId: string) =>
    `aomi:commit-recovery:${encodeURIComponent(threadId)}:${encodeURIComponent(commitId)}`;
  return {
    load(threadId, commitId) {
      try {
        const value = storage.migrate(
          key(threadId, commitId),
          key(threadId, commitId),
        );
        if (!value) return undefined;
        const record = JSON.parse(value) as Partial<CommitRecoveryRecord>;
        const rejection = record.rejection;
        return typeof record.clientRequestId === "string"
          ? {
              clientRequestId: record.clientRequestId,
              ...(typeof record.attemptId === "string"
                ? { attemptId: record.attemptId }
                : {}),
              ...(typeof record.callsId === "string"
                ? { callsId: record.callsId }
                : {}),
              ...(record.notSubmitted === true
                ? { notSubmitted: true as const }
                : {}),
              ...(typeof record.transactionId === "string"
                ? { transactionId: record.transactionId }
                : {}),
              ...(Array.isArray(record.transactionIds) &&
              record.transactionIds.length > 0 &&
              record.transactionIds.every((id) => typeof id === "string")
                ? { transactionIds: record.transactionIds }
                : {}),
              ...(record.rejected === true ? { rejected: true as const } : {}),
              ...(rejection?.kind === "rejected" &&
              rejection.provider_code === "4001" &&
              rejection.reason_category === "user_rejected"
                ? {
                    rejection: {
                      kind: "rejected" as const,
                      ...(rejection.phase === "chain_switch" ||
                      rejection.phase === "transaction_request"
                        ? { phase: rejection.phase }
                        : {}),
                      provider_code: "4001" as const,
                      reason_category: "user_rejected" as const,
                    },
                  }
                : {}),
            }
          : undefined;
      } catch {
        return undefined;
      }
    },
    save(threadId, commitId, record) {
      storage.set(key(threadId, commitId), JSON.stringify(record));
    },
    remove(threadId, commitId) {
      storage.remove(key(threadId, commitId));
    },
  };
}

/** Adapts wallet-kit methods into the wallet subroutines used by ActionHandler. */
export function useActionCapabilities(): ActionCapabilities {
  const wallet = useAomiWalletKit();
  return useMemo(
    () => walletCapabilities(localWallets(wallet, "action")),
    [wallet],
  );
}

function evmWallet(wallet: ReturnType<typeof useAomiWalletKit>): EvmWallet {
  const address = wallet.identity.address;
  if (!address) throw new Error("No EVM wallet is active");
  const sendCalls = wallet.sendTransaction
    ? async ({
        chainId,
        calls,
      }: Parameters<NonNullable<EvmWallet["sendCalls"]>>[0]) => {
        const payload: WalletTxPayload = {
          requestId: "action",
          // execute_evm is the ordinary Wallet route. AA arrives separately
          // as an owner-authorization request for a backend operation.
          aaPreference: "none",
          chainId,
          calls: calls.map((call, index) => ({
            ...call,
            txId: index + 1,
            chainId,
            from: address,
          })),
          txIds: calls.map((_, index) => index + 1),
        };
        const result = await wallet.sendTransaction!(payload, {
          chainIdAlreadySelected: chainId,
        });
        return { hash: result.txHash, hashes: result.txHashes };
      }
    : undefined;

  return {
    address,
    preparePreparedTransaction: wallet.preparePreparedEvmTransaction,
    sendPreparedTransaction: wallet.sendPreparedEvmTransaction,
    sendPreparedCalls: wallet.sendPreparedEvmCalls,
    getCallsStatus: wallet.getEvmCallsStatus,
    waitForReceipt: wallet.waitForEvmReceipt,
    supportsAtomicBatch: wallet.supportsAtomicEvmBatch,
    signTransaction: wallet.signEvmTransaction,
    signPreparedMessage: wallet.signPreparedEvmMessage,
    broadcastTransaction: async (bytes, chainId) => {
      const chain = wallet.supportedChains?.find(
        (chain) => chain.id === chainId,
      );
      if (!chain) throw new Error("Commit network is not configured");
      return createPublicClient({
        chain,
        transport: http(),
      }).sendRawTransaction({ serializedTransaction: bytes as `0x${string}` });
    },
    chainId: () => wallet.identity.chainId,
    supportsChain: (chainId) => listsEvmChain(wallet, chainId) !== false,
    switchChain: (chainId) => switchEvm(wallet, chainId),
    sendCalls,
    signMessage: wallet.signMessage
      ? async ({ message, chainId }) =>
          wallet.signMessage!({
            non_typed_data: message,
            signer: address,
            chainId,
          })
      : undefined,
    signTypedData: wallet.signTypedData
      ? async ({ typedData, chainId }) =>
          wallet.signTypedData!({
            typed_data: typedData,
            signer: address,
            chainId,
          })
      : undefined,
  };
}

function svmWallet(
  wallet: ReturnType<typeof useAomiWalletKit>,
  purpose: "commit" | "action",
): SvmWallet {
  const address = wallet.identity.svmAddress;
  if (!address) throw new Error("No SVM wallet is active");
  const payload = (
    transactionBase64: string,
    cluster?: string,
  ): WalletSolanaSignPayload => ({
    requestId: "action",
    unsignedTx: transactionBase64,
    cluster,
  });

  return {
    address,
    broadcastTransaction: async (bytes, cluster) => {
      // A commit names its cluster as Solana does (`mainnet-beta`); the
      // wallet kit's networks use `solana:mainnet`.
      const normalized = normalizeSolanaCluster(cluster);
      const network = wallet.supportedNetworks?.solana.find(
        (network) => network.cluster === normalized,
      );
      if (!network) throw new Error("Commit cluster is not configured");
      const connection = new SolanaConnection(network.rpcHttpUrl, "confirmed");
      return connection.sendRawTransaction(decodeBase64(bytes), {
        skipPreflight: false,
      });
    },
    cluster: () => wallet.selectedSolanaNetwork?.cluster,
    switchCluster: (cluster) => switchSvm(wallet, cluster),
    signTransaction: wallet.signSolanaTransaction
      ? async ({ transactionBase64, cluster }) => {
          const result = await wallet.signSolanaTransaction!(
            payload(transactionBase64, cluster),
          );
          return {
            signedTransaction: result.signedTx,
            signature: extractPayerSignature(
              result.signedTx,
              transactionBase64,
              purpose,
            ),
          };
        }
      : undefined,
    signAllTransactions: wallet.signAllSolanaTransactions
      ? async (inputs) => {
          const results = await wallet.signAllSolanaTransactions!(
            inputs.map(({ transactionBase64, cluster }) =>
              payload(transactionBase64, cluster),
            ),
          );
          return results.map(({ signedTx }, index) => ({
            signedTransaction: signedTx,
            signature: extractPayerSignature(
              signedTx,
              inputs[index].transactionBase64,
              purpose,
            ),
          }));
        }
      : undefined,
    signAndSendTransaction: canSendSolana(wallet)
      ? async ({ transactionBase64, cluster }) => {
          const result = await sendSolana(
            wallet,
            payload(transactionBase64, cluster),
          );
          return {
            signature: result.signature,
            signedTransaction: result.signedTx,
          };
        }
      : undefined,
    signMessage: wallet.signSolanaMessage
      ? async ({ messageBase64, cluster }) => {
          return wallet.signSolanaMessage!({
            message: messageBase64,
            cluster,
          });
        }
      : undefined,
  };
}

/** Whether the kit lists the chain; undefined when it lists no networks. */
function listsEvmChain(
  wallet: ReturnType<typeof useAomiWalletKit>,
  chainId: number,
): boolean | undefined {
  return wallet.supportedNetworks?.evm?.some(
    (network) => parseChainId(network.id) === chainId,
  );
}

async function switchEvm(
  wallet: ReturnType<typeof useAomiWalletKit>,
  chainId: number,
): Promise<void> {
  if (chainId === wallet.identity.chainId) return;
  if (listsEvmChain(wallet, chainId) === false || !wallet.switchChain) {
    throw new Error(`The active wallet cannot switch to network ${chainId}`);
  }
  await wallet.switchChain(chainId);
}

async function switchSvm(
  wallet: ReturnType<typeof useAomiWalletKit>,
  cluster?: string,
): Promise<void> {
  if (!cluster) return;
  const normalized = normalizeSolanaCluster(cluster);
  const target = wallet.supportedNetworks?.solana?.find(
    (network) => network.cluster === normalized,
  );
  if (!target) throw new Error(`Unsupported Solana cluster: ${cluster}`);
  if (wallet.selectedSolanaNetwork?.id === target.id) return;
  if (!wallet.selectNetwork || wallet.solanaNetworkSwitchRequiresReconnect) {
    throw new Error(`Reconnect the SVM wallet on ${normalized} before signing`);
  }
  await wallet.selectNetwork({ family: "svm", networkId: target.id });
}
