"use client";

import { createContext, useContext } from "react";
import type { AomiWalletOption, WalletFamily } from "@/wallet/types";

/** What the kit asks the wallet sheet to show. */
export type SheetRequest =
  /** `family`: only wallets that sign there. `onAdded` hears of the wallet this
   * very request added, and of nothing once the sheet was closed. */
  | {
      kind: "add";
      family?: WalletFamily;
      onAdded?: (wallet: { family: WalletFamily; address: string }) => void;
    }
  | { kind: "verify" }
  | { kind: "switch"; key: string }
  | { kind: "connect"; key: string };

/**
 * One per wallet kit: the kit asks, and the frame's wallet sheet answers, so
 * Settings and menus can open sign-in steps. Only the latest sheet answers,
 * so a request never opens two.
 */
export function createSheetChannel() {
  const listeners = new Set<(request: SheetRequest) => void>();
  const closeListeners = new Set<() => void>();
  return {
    /** The provider SDK opens outside the sheet. Only its local login can accept this handoff. */
    providerLogin: undefined as ((userId: string) => void) | undefined,
    request(request: SheetRequest) {
      [...listeners].at(-1)?.(request);
    },
    subscribe(listener: (request: SheetRequest) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** The sheet closed, finished or dismissed. */
    closed() {
      for (const listener of closeListeners) listener();
    },
    onClosed(listener: () => void) {
      closeListeners.add(listener);
      return () => {
        closeListeners.delete(listener);
      };
    },
  };
}

export type SheetChannel = ReturnType<typeof createSheetChannel>;

export const SheetChannelContext = createContext<SheetChannel | null>(null);

export const useSheetChannel = () => useContext(SheetChannelContext);

/** Host-owned provider choices; selecting one does not grant wallet authority. */
export const WalletSignInOptionsContext = createContext<
  readonly (AomiWalletOption & { connect: () => Promise<void> })[]
>([]);
