"use client";

import { useEffect } from "react";
import type { WalletRegistryStore } from "@/wallet/registry/store";
import type { SafeSvmWalletState } from "./wallet-runtime";

export function useSvmRegistrySource(
  store: WalletRegistryStore,
  opts: { svmWallet: SafeSvmWalletState },
): void {
  const { publicKey, walletName, providerId, transport } = opts.svmWallet;
  useEffect(() => {
    store.dispatch({
      type: "svm/changed",
      // This hook publishes exactly one merged source. Losing it also removes
      // the previous embedded row, even if the new snapshot has no public key.
      stableId: "selected-svm",
      publicKey: publicKey ?? null,
      kind: transport === "embedded" ? "embedded-session" : "svm",
      providerId,
      walletName: walletName ?? null,
      now: Date.now(),
    });
  }, [publicKey, walletName, providerId, transport, store]);
}
