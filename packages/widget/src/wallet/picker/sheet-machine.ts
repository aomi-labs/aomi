import type { WalletFamily } from "@/wallet/types";
import type { MergeOffer } from "@/wallet/account/types";

/** Signed out, the sheet signs in; signed in, it adds to the account. */
export type SheetMode = "sign-in" | "add";

/** An address the sheet is working on. */
export type SheetTarget = {
  family: WalletFamily;
  address: string;
  /** The wallet app, e.g. "Rabby". */
  brand?: string;
  /** The kit account id that signs for it, once connected. */
  accountId?: string;
  chainId?: number;
};

/** `only`: one family's wallets, kept until the sheet closes. */
export type SheetState =
  | { step: "closed" }
  | { step: "choose"; mode: SheetMode; only?: WalletFamily; error?: string }
  /** Name a new agent wallet (from "Add a wallet"). */
  | { step: "agent"; mode: SheetMode; only?: WalletFamily }
  | {
      step: "connecting";
      mode: SheetMode;
      only?: WalletFamily;
      brand: string;
      /** Set when the user asked for one address (activateWallet). */
      expected?: SheetTarget;
    }
  | {
      step: "signing";
      mode: SheetMode;
      only?: WalletFamily;
      target: SheetTarget;
    }
  /** The signature prompt was dismissed or failed; one click asks again. */
  | {
      step: "verify";
      mode: SheetMode;
      only?: WalletFamily;
      target: SheetTarget;
      error?: string;
    }
  /** The wallet app moved to an address that is not in the account. */
  | { step: "detected"; target: SheetTarget; previous?: string }
  /** Waiting for the wallet app to show this address. */
  | { step: "switch"; target: SheetTarget }
  | { step: "merge"; target: SheetTarget; offer: MergeOffer };

export type SheetEvent =
  | { type: "open"; mode: SheetMode; only?: WalletFamily }
  | { type: "agent" }
  | { type: "connect"; brand: string; expected?: SheetTarget }
  | { type: "sign"; target: SheetTarget }
  | { type: "verify"; target: SheetTarget; error?: string }
  | { type: "detected"; target: SheetTarget; previous?: string }
  | { type: "switch"; target: SheetTarget }
  | { type: "merge"; target: SheetTarget; offer: MergeOffer }
  | { type: "back"; error?: string }
  | { type: "close" };

export const CLOSED_SHEET: SheetState = { step: "closed" };

function modeOf(state: SheetState): {
  mode: SheetMode;
  only?: WalletFamily;
} {
  if (!("mode" in state)) return { mode: "add" };
  return { mode: state.mode, ...(state.only ? { only: state.only } : {}) };
}

export function sheetReducer(state: SheetState, event: SheetEvent): SheetState {
  switch (event.type) {
    case "open":
      return {
        step: "choose",
        mode: event.mode,
        ...(event.only ? { only: event.only } : {}),
      };
    case "agent":
      return { step: "agent", ...modeOf(state) };
    case "connect":
      return {
        step: "connecting",
        ...modeOf(state),
        brand: event.brand,
        ...(event.expected ? { expected: event.expected } : {}),
      };
    case "sign":
      return { step: "signing", ...modeOf(state), target: event.target };
    case "verify":
      return {
        step: "verify",
        ...modeOf(state),
        target: event.target,
        ...(event.error ? { error: event.error } : {}),
      };
    case "detected":
      // Never interrupt a flow the user started.
      return state.step === "closed"
        ? {
            step: "detected",
            target: event.target,
            ...(event.previous ? { previous: event.previous } : {}),
          }
        : state;
    case "switch":
      return { step: "switch", target: event.target };
    case "merge":
      return { step: "merge", target: event.target, offer: event.offer };
    case "back":
      return {
        step: "choose",
        ...modeOf(state),
        ...(event.error ? { error: event.error } : {}),
      };
    case "close":
      return CLOSED_SHEET;
  }
}
