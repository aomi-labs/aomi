"use client";

import { useRef } from "react";
import type { AomiSignResult, AomiToSignNow } from "@aomi-labs/client";
import { useAomiWalletKit } from "@/wallet/context";
import { walletKey } from "@/wallet/wallet-utils";
import { isExpectedWalletCancellation } from "@/wallet/picker/wallet-cancellation";
import { familyOf } from "./protection-model";

/**
 * Asks the wallet of this browser for one signature, over exactly the payload
 * the server made. An EVM wallet is on the payload's chain first; a Solana
 * transaction is signed and not sent. A no in the wallet is an answer too.
 */
export function usePayloadSigner() {
  const kit = useAomiWalletKit();
  // A chain switch renders a new kit while this waits for it.
  const latest = useRef(kit);
  latest.current = kit;
  return async (ask: AomiToSignNow): Promise<AomiSignResult> => {
    try {
      return await signPayload(ask, () => latest.current);
    } catch (error) {
      if (isExpectedWalletCancellation(error)) return { kind: "rejected" };
      throw error;
    }
  };
}

async function signPayload(
  { signer, chain, payload }: AomiToSignNow,
  kit: () => ReturnType<typeof useAomiWalletKit>,
): Promise<AomiSignResult> {
  const family = familyOf(chain);
  const { identity } = kit();
  const active = family === "evm" ? identity.address : identity.svmAddress;
  if (!active || walletKey(family, active) !== walletKey(family, signer))
    throw new Error("The wallet that has to sign is not active.");
  if (payload.kind === "solana_transaction") {
    const sign = kit().signSolanaTransaction;
    if (family !== "svm" || !sign)
      throw new Error("This wallet can’t sign on Solana.");
    const { signedTx } = await sign({
      requestId: "protection",
      unsignedTx: payload.transaction_base64,
    });
    return { kind: "transaction", transaction_base64: signedTx };
  }
  const chainId = Number(chain.slice("eip155:".length));
  const domain = payload.typed_data.domain as { chainId?: unknown } | undefined;
  // What the wallet shows must be the chain the page names.
  if (
    family !== "evm" ||
    (domain?.chainId !== undefined && Number(domain.chainId) !== chainId)
  )
    throw new Error("This signature is for another chain.");
  if (identity.chainId !== chainId) {
    const { switchChain } = kit();
    if (!switchChain) throw new Error("This wallet can’t switch chains.");
    await switchChain(chainId);
  }
  const { signPreparedEvmMessage, signTypedData } = kit();
  if (signPreparedEvmMessage)
    return {
      kind: "signature",
      signature: await signPreparedEvmMessage({
        kind: "evm_message",
        signer,
        chain_id: chainId,
        message: { format: "typed_data", typed_data: payload.typed_data },
      } as Parameters<typeof signPreparedEvmMessage>[0]),
    };
  if (!signTypedData) throw new Error("This wallet can’t sign messages.");
  const { signature } = await signTypedData({
    typed_data: payload.typed_data,
    signer,
    chainId,
  });
  return { kind: "signature", signature };
}
