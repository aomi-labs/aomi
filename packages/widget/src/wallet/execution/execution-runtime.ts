"use client";

import {
  toViemSignMessageArgs,
  toViemSignTypedDataArgs,
} from "@aomi-labs/client";
import { settledCalls } from "@aomi-labs/client/viem";
import { walletDebug } from "@/wallet/wallet-debug";
import type { EvmExecutionRuntime } from "@/wallet/composer/types";
import type { EvmWalletRuntime } from "@/wallet/runtime/evm/wallet-runtime";
import type { Address, WalletClient } from "viem";
import {
  normalizeEvmWalletTarget,
  partialWalletExecution,
} from "@aomi-labs/client";
import type { EvmWallet, WalletEip712Payload } from "@aomi-labs/client";
import {
  executeWalletKitTransaction,
  getPreferredRpcUrl,
  sendWalletCallBundle,
  describeAtomicBatch,
  type WalletExecutionKitState,
  waitForReceipt,
} from "./wallet-execution";
import {
  knownNoBatch,
  markNoBatch,
} from "@/wallet/runtime/evm/capability-probe";
import {
  connectorWalletKey,
  shouldProbeWalletCapabilities,
} from "@/wallet/runtime/evm/wagmi-hooks";

type PreparedTransaction = Parameters<
  NonNullable<EvmWallet["sendPreparedTransaction"]>
>[0];

// An extension may never answer when locked. A timed-out read must not
// hold the review open or resume the send when the extension wakes up.
async function walletRead<T>(read: Promise<T>, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), 4000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function walletFailure(action: string, cause: unknown): Error {
  const detail = cause instanceof Error ? cause.message : String(cause);
  return new Error("Wallet " + action + " failed: " + detail, { cause });
}

/**
 * Map a shared `EvmWalletRuntime` into the composer's `EvmExecutionRuntime`
 * shape. Every provider lane (Privy, wallets-only) passes the same dozen
 * wagmi passthrough fields; the only differences are provider-specific
 * `overrides` (smart-wallet send/sign), so they spread on top. Keeps the
 * signing surface in one place instead of three copies.
 */
export function buildEvmExecutionRuntime(
  evm: EvmWalletRuntime,
  overrides?: Partial<EvmExecutionRuntime>,
): EvmExecutionRuntime {
  const runtime: EvmExecutionRuntime = {
    activeConnector: evm.activeConnector,
    capabilities: evm.capabilities,
    chainsById: evm.chainsById,
    currentChainId: evm.activeEvmConnection?.chainId,
    getWalletClientFor: evm.getWalletClientFor,
    sendCallsSyncAsync: evm.sendCallsSyncAsync,
    sendTransactionAsync: evm.sendTransactionAsync,
    shouldUseExternalSigner: evm.shouldUseExternalSigner,
    signMessageAsync: evm.signMessageAsync,
    signTypedDataAsync: evm.signTypedDataAsync,
    switchChainAsync: evm.switchChainAsync,
    walletClient: evm.walletClient,
    ...overrides,
  };
  const {
    activeConnector,
    capabilities,
    sendCallsSyncAsync,
    sendTransactionAsync,
    signTypedDataAsync,
    signMessageAsync,
    switchChainAsync,
  } = runtime;
  const activeAddress = evm.activeEvmConnection?.address;
  const walletClient = runtime.walletClient as WalletClient | undefined;
  const external = activeConnector && activeAddress;
  const isLocal = walletClient?.account?.type === "local";
  const canSendPreparedTransaction =
    (external && sendTransactionAsync) || isLocal;
  const canSignPreparedMessage =
    (external && signTypedDataAsync && signMessageAsync) || isLocal;
  // EIP-5792 bundles go through the connected wallet only.
  const canSendPreparedCalls = Boolean(
    external && sendTransactionAsync && sendCallsSyncAsync,
  );
  // Rabby isn't probed (its probe prompts the user), so it isn't bundled.
  const identity = {
    account: activeAddress as Address | undefined,
    connector: activeConnector,
    stableId: evm.activeEvmConnection?.stableId,
    walletName: evm.activeEvmConnection?.walletName,
  };
  const provider = connectorWalletKey(identity);
  const providerKey = `${activeConnector?.uid}:${provider}`;
  const batches =
    canSendPreparedCalls && shouldProbeWalletCapabilities(identity);
  const assertActiveSignerAddress = (payload: { signer: string }) => {
    const address = activeAddress ?? walletClient?.account?.address;
    if (!address || address.toLowerCase() !== payload.signer.toLowerCase())
      throw new Error("Expected signing wallet is not active");
  };
  // MetaMask can lock while the selected address is still cached. Other
  // connectors may prompt just for reading accounts.
  const checkConnectorAccess = async (signer: string) => {
    if (!activeConnector || provider !== "metamask") return;
    const hint =
      "Unlock MetaMask and connect the selected account, then try again.";
    const accounts = await walletRead(
      activeConnector.getAccounts(),
      hint,
    ).catch((cause) => {
      throw new Error(hint, { cause });
    });
    if (
      !accounts.some(
        (account) => account.toLowerCase() === signer.toLowerCase(),
      )
    )
      throw new Error(hint);
  };
  const selectExternalChain = async (
    payload: Pick<PreparedTransaction, "signer" | "chain_id">,
    onPhase?: Parameters<NonNullable<EvmWallet["sendPreparedTransaction"]>>[1],
    currentChainId = runtime.currentChainId,
  ) => {
    assertActiveSignerAddress(payload);
    if (!activeConnector)
      throw new Error("Expected signing wallet is not connected");
    if (currentChainId === payload.chain_id) return;
    if (!switchChainAsync)
      throw new Error(
        `EVM wallet cannot switch to network ${payload.chain_id}`,
      );
    onPhase?.("switching_chain");
    try {
      await switchChainAsync({
        chainId: payload.chain_id,
        connector: activeConnector,
      });
    } catch (error) {
      throw walletFailure("network switch", error);
    }
  };
  // The SDK switches before signing typed data. Check the pinned connector
  // directly in case a stale selected network made that switch a no-op.
  const checkSigningChain = async (
    payload: Pick<PreparedTransaction, "signer" | "chain_id">,
  ) => {
    if (!activeConnector) return;
    const chain = runtime.chainsById[payload.chain_id];
    const hint = `Switch your wallet to ${chain?.name ?? `chain ${payload.chain_id}`} to sign this request.`;
    const read = () => walletRead(activeConnector.getChainId(), hint);
    const live = await read();
    if (live === payload.chain_id) return;
    // Never repeat a switch already requested by the SDK.
    if (!chain || runtime.currentChainId !== payload.chain_id)
      throw new Error(hint);
    await selectExternalChain(payload, undefined, live);
    if ((await read()) !== payload.chain_id) throw new Error(hint);
  };
  const signerClient = async (signer: string) => {
    const client = (
      activeConnector
        ? await runtime.getWalletClientFor({
            connector: activeConnector,
          })
        : runtime.walletClient
    ) as WalletClient | undefined;
    if (
      !client?.account ||
      client.account.address.toLowerCase() !== signer.toLowerCase()
    )
      throw new Error("Expected signing wallet is not active");
    return { client, account: client.account };
  };
  const localPreparedClient = async (payload: PreparedTransaction) => {
    const client = walletClient;
    assertActiveSignerAddress(payload);
    const account = client?.account;
    if (!account || account.type !== "local")
      throw new Error("Prepared local wallet client is unavailable");
    if ((await client.getChainId()) !== payload.chain_id)
      throw new Error("Expected signing wallet is on the wrong network");
    const chain = runtime.chainsById[payload.chain_id];
    if (!chain) throw new Error("Commit network is not configured");
    return { client, chain, account };
  };

  function kitState(
    account: `0x${string}` | undefined,
    onAccepted?: (callsId: string) => void,
  ): WalletExecutionKitState {
    const signer = { account, connector: activeConnector };
    return {
      currentChainId: runtime.currentChainId,
      capabilities,
      sendCallsSyncAsync: sendCallsSyncAsync
        ? (args) => sendCallsSyncAsync({ ...args, onAccepted, ...signer })
        : undefined,
      sendTransactionAsync: sendTransactionAsync
        ? (args) => sendTransactionAsync({ ...args, ...signer })
        : undefined,
      switchChainAsync: switchChainAsync
        ? ({ chainId }) =>
            switchChainAsync({ chainId, connector: activeConnector })
        : undefined,
      chainsById: runtime.chainsById,
      getPreferredRpcUrl,
      waitForTransactionReceipt: runtime.waitForTransactionReceipt,
    };
  }

  return {
    ...runtime,
    preparePreparedEvmTransaction:
      runtime.preparePreparedEvmTransaction ??
      (canSendPreparedTransaction
        ? async (payload) => {
            normalizeEvmWalletTarget(payload.transaction.to);
            if (!activeConnector) {
              await localPreparedClient(payload);
              return;
            }
            assertActiveSignerAddress(payload);
            if (!runtime.chainsById[payload.chain_id])
              throw new Error("Commit network is not configured");
            if (
              runtime.currentChainId !== payload.chain_id &&
              !switchChainAsync
            )
              throw new Error(
                `EVM wallet cannot switch to network ${payload.chain_id}`,
              );
            await checkConnectorAccess(payload.signer);
          }
        : undefined),
    sendPreparedEvmTransaction:
      runtime.sendPreparedEvmTransaction ??
      (canSendPreparedTransaction
        ? async (payload, onPhase) => {
            const tx = payload.transaction;
            const to = normalizeEvmWalletTarget(tx.to);
            if (activeConnector && sendTransactionAsync) {
              await selectExternalChain(payload, onPhase);
              // Browser sends use the wallet's current pending nonce. The
              // staged nonce may have changed before the user approves.
              onPhase?.("awaiting_wallet");
              return sendTransactionAsync({
                account: payload.signer as `0x${string}`,
                chainId: payload.chain_id,
                connector: activeConnector,
                to,
                data: tx.data as `0x${string}`,
                value: BigInt(tx.value),
              }).catch((error) => {
                throw walletFailure("transaction request", error);
              });
            }
            const { client, chain, account } =
              await localPreparedClient(payload);
            onPhase?.("submitting");
            return client.sendTransaction({
              account,
              chain,
              type: "eip1559",
              to,
              data: tx.data as `0x${string}`,
              value: BigInt(tx.value),
              gas: BigInt(tx.gas_limit),
              maxFeePerGas: BigInt(tx.max_fee_per_gas),
              maxPriorityFeePerGas: BigInt(tx.max_priority_fee_per_gas),
            });
          }
        : undefined),
    // Display only: the wagmi public client for the chain, else its RPC.
    waitForEvmReceipt:
      runtime.waitForEvmReceipt ??
      evm.waitForReceipt ??
      (({ chainId, hash }) =>
        waitForReceipt(
          {
            chainsById: runtime.chainsById,
            waitForTransactionReceipt: runtime.waitForTransactionReceipt,
          },
          chainId,
          hash as `0x${string}`,
        )),
    supportsAtomicEvmBatch:
      runtime.supportsAtomicEvmBatch ??
      (batches
        ? (chainId) => {
            const decision = knownNoBatch(providerKey, chainId, activeAddress!)
              ? { supported: false, reason: "refused" }
              : describeAtomicBatch(capabilities, chainId);
            walletDebug("aa:batch-decision", {
              chainId,
              connector: activeConnector?.id,
              ...decision,
            });
            return decision.supported;
          }
        : undefined),
    getEvmCallsStatus:
      runtime.getEvmCallsStatus ??
      (activeConnector && activeAddress
        ? async (id, chainId) => {
            const status = await walletRead(
              signerClient(activeAddress).then(({ client }) =>
                client.getCallsStatus({ id }),
              ),
              "Wallet status unavailable. Check your wallet before trying again.",
            );
            return settledCalls(status, chainId, runtime.currentChainId);
          }
        : undefined),
    sendPreparedEvmCalls:
      runtime.sendPreparedEvmCalls ??
      (canSendPreparedCalls
        ? async (payload, onPhase, onAccepted) => {
            assertActiveSignerAddress(payload);
            if (!runtime.chainsById[payload.chain_id])
              throw new Error("Commit network is not configured");
            return sendWalletCallBundle({
              onRefused: () =>
                markNoBatch(providerKey, payload.chain_id, payload.signer),
              calls: payload.calls.map((call) => ({
                chainId: payload.chain_id,
                to: normalizeEvmWalletTarget(call.to),
                value: BigInt(call.value),
                data: call.data as `0x${string}`,
              })),
              state: kitState(payload.signer as `0x${string}`, onAccepted),
              onPhase,
            }).catch((error) => {
              if (partialWalletExecution(error)) throw error;
              throw walletFailure("batch request", error);
            });
          }
        : undefined),
    signEvmTransaction:
      runtime.signEvmTransaction ??
      (async (payload) => {
        const { client, account } = await signerClient(payload.signer);
        const chain = runtime.chainsById[payload.chain_id];
        if (!chain) throw new Error("Commit network is not configured");
        const tx = payload.transaction;
        return client.signTransaction({
          account,
          chain,
          type: "eip1559",
          nonce: payload.nonce,
          to: tx.to as `0x${string}`,
          data: tx.data as `0x${string}`,
          value: BigInt(tx.value),
          gas: BigInt(tx.gas_limit),
          maxFeePerGas: BigInt(tx.max_fee_per_gas),
          maxPriorityFeePerGas: BigInt(tx.max_priority_fee_per_gas),
        });
      }),
    signPreparedEvmMessage:
      runtime.signPreparedEvmMessage ??
      (canSignPreparedMessage
        ? async (payload) => {
            assertActiveSignerAddress(payload);
            const account = payload.signer as `0x${string}`;
            const message = payload.message;
            const typed =
              message.format === "typed_data"
                ? toViemSignTypedDataArgs({
                    typed_data:
                      message.typed_data as WalletEip712Payload["typed_data"],
                  })
                : undefined;
            // `0x` hex is signed as its bytes, other text as UTF-8.
            const personal =
              message.format === "personal"
                ? toViemSignMessageArgs({ non_typed_data: message.message })
                : undefined;
            if (!typed && !personal)
              throw new Error("Message commit has nothing to sign");
            if (activeConnector && signTypedDataAsync && signMessageAsync) {
              if (typed?.domain?.chainId !== undefined) {
                // A domain chain with no configured network is not one the
                // wallet can be on. Its own refusal, if any, is reported.
                const domainOnly =
                  typed.domain.chainId === payload.chain_id &&
                  !runtime.chainsById[payload.chain_id];
                if (!domainOnly) await checkSigningChain(payload);
                await checkConnectorAccess(payload.signer);
              }
              return (
                typed
                  ? signTypedDataAsync({
                      ...typed,
                      account,
                      connector: activeConnector,
                    })
                  : signMessageAsync({
                      ...personal,
                      account,
                      connector: activeConnector,
                    })
              ).catch((error: unknown) => {
                throw walletFailure("signature request", error);
              });
            }
            const local = walletClient?.account;
            if (!walletClient || local?.type !== "local")
              throw new Error("Expected signing wallet is not connected");
            return typed
              ? walletClient.signTypedData({
                  ...(typed as Parameters<WalletClient["signTypedData"]>[0]),
                  account: local,
                })
              : walletClient.signMessage({
                  ...(personal as Parameters<WalletClient["signMessage"]>[0]),
                  account: local,
                });
          }
        : undefined),
    sendTransaction:
      runtime.sendTransaction ??
      (sendTransactionAsync
        ? async (payload, execution) =>
            executeWalletKitTransaction({
              payload,
              state: {
                ...kitState(activeAddress as `0x${string}` | undefined),
                currentChainId:
                  execution?.chainIdAlreadySelected ?? runtime.currentChainId,
                nativeWalletExecution: runtime.nativeWalletExecution,
              },
            })
        : undefined),
    signTypedData:
      runtime.signTypedData ??
      (signTypedDataAsync
        ? async (payload) => {
            const signArgs = toViemSignTypedDataArgs(payload);
            if (!signArgs) {
              throw new Error("Missing typed_data payload");
            }
            const signature = await signTypedDataAsync({
              ...(signArgs as Record<string, unknown>),
              account: payload.signer ?? evm.activeEvmConnection?.address,
              connector: activeConnector,
            } as never);
            return { signature };
          }
        : undefined),
    signMessage:
      runtime.signMessage ??
      (evm.signMessageForAccount || signMessageAsync
        ? async (payload) => {
            const messageArgs = toViemSignMessageArgs(payload);
            if (!messageArgs) {
              throw new Error("Missing non_typed_data payload");
            }
            const activeAccountId = evm.activeAccount?.id;
            if (
              activeAccountId &&
              evm.signMessageForAccount &&
              typeof messageArgs.message === "string"
            ) {
              return {
                signature: await evm.signMessageForAccount({
                  accountId: activeAccountId,
                  message: messageArgs.message,
                  chainId: runtime.currentChainId,
                }),
              };
            }
            // The outer guard admits this branch when only
            // `signMessageForAccount` exists but its preconditions above are not
            // met; fail loudly instead of dereferencing an undefined signer.
            if (!signMessageAsync) {
              throw new Error("No EVM signer available to sign message");
            }
            const signature = await signMessageAsync({
              ...(messageArgs as Record<string, unknown>),
              connector: activeConnector,
            } as never);
            return { signature };
          }
        : undefined),
  };
}
