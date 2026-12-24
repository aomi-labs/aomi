"use client";

import { toAAWalletCalls, type WalletTxPayload } from "@aomi-labs/client";
import type { Hex } from "viem";
import type { AomiTxResult } from "@/wallet/types";
import type { SmartWalletsHook } from "./privy-auth";

export async function sendPrivySmartWalletTransaction({
  requireSigner,
  payload,
  getClientForChain,
  wagmiChainId,
  smartAddress,
}: {
  requireSigner: () => void;
  payload: WalletTxPayload;
  getClientForChain: SmartWalletsHook["getClientForChain"];
  wagmiChainId?: number;
  smartAddress?: Hex;
}): Promise<AomiTxResult> {
  const targetChainId = payload.chainId ?? wagmiChainId;
  if (!targetChainId || !smartAddress)
    throw new Error("Missing Privy smart account or chain");
  const callList = toAAWalletCalls(payload, targetChainId);
  if (callList.length === 0) {
    throw new Error("pending_transaction_missing_call_data");
  }

  requireSigner();
  const client = await getClientForChain({ id: targetChainId });
  if (
    client?.account?.address?.toLowerCase() !== smartAddress.toLowerCase() ||
    client.chain?.id !== targetChainId
  ) {
    throw new Error("Privy smart account or chain changed");
  }
  requireSigner();
  const isBatch = callList.length > 1;
  const txHash = isBatch
    ? await (
        client.sendTransaction as (args: {
          calls: Array<{ to: Hex; value: bigint; data?: Hex }>;
        }) => Promise<Hex>
      )({
        calls: callList.map((c) => ({
          to: c.to,
          value: c.value,
          data: c.data,
        })),
      })
    : await client.sendTransaction({
        to: callList[0].to,
        value: callList[0].value,
        data: callList[0].data,
      });

  return {
    txHash,
    amount: payload.value,
    aaRequestedMode: isBatch ? "4337" : "none",
    aaResolvedMode: "4337",
    executionKind: "privy_smart_wallet_4337",
    batched: isBatch,
    callCount: callList.length,
    sponsored: undefined,
    SmartAccount4337: smartAddress,
  };
}
