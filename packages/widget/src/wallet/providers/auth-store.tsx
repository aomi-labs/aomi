"use client";

import { createContext, useContext, useSyncExternalStore } from "react";
import { AOMI_BOOTING_WALLET_KIT } from "@/wallet/context";
import type { AomiWalletKit } from "@/wallet/types";

/** One store for each selected provider instance. SDK trees publish; chat observes without reparenting. */
export function createWalletAuthStore() {
  let snapshot = {
    kit: AOMI_BOOTING_WALLET_KIT,
    /** Why the provider island could not start; shown inside the widget. */
    failure: null as string | null,
  };
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const show = (kit: AomiWalletKit) => {
    if (snapshot.kit === kit) return;
    snapshot = { ...snapshot, kit };
    notify();
  };
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish: show,
    publishFailure(failure: string | null) {
      if (snapshot.failure === failure) return;
      snapshot = { ...snapshot, failure };
      notify();
    },
  };
}
export type WalletAuthStore = ReturnType<typeof createWalletAuthStore>;
export const WalletAuthPublisherContext = createContext<
  ((kit: AomiWalletKit) => void) | null
>(null);
export const useWalletAuthPublisher = () =>
  useContext(WalletAuthPublisherContext);
export function useWalletAuthStore(store: WalletAuthStore) {
  return useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
}
