"use client";

import { useEffect } from "react";
import type { WalletRegistryStore } from "@/wallet/registry/store";

export type EmbeddedSessionSourceSnapshot = {
  up: boolean;
  providerId: string;
  uid: string;
  stableId: string;
  walletName: string;
  embeddedEvmAddress: string | null;
  chainId?: number | null;
};

export function useEmbeddedSessionSource(
  store: WalletRegistryStore,
  snapshot: EmbeddedSessionSourceSnapshot,
): void {
  const {
    chainId,
    embeddedEvmAddress,
    providerId,
    stableId,
    uid,
    up,
    walletName,
  } = snapshot;
  useEffect(() => {
    store.dispatch({
      type: "provider/embedded-session-changed",
      up,
      providerId,
      uid,
      stableId,
      walletName,
      embeddedEvmAddress,
      chainId,
      now: Date.now(),
    });
  }, [
    chainId,
    embeddedEvmAddress,
    providerId,
    stableId,
    store,
    uid,
    up,
    walletName,
  ]);
}
