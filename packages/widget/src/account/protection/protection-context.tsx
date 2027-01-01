"use client";

import { createContext, useContext } from "react";
import type { AomiProtectionChain } from "@aomi-labs/client";
import type { ProtectionFlow } from "./use-protection-flow";
import { openChains, protectedChains, unreadChains } from "./protection-model";

/** What a rule on the page has to know about its wallet's protection. */
export type Protected = {
  /** On somewhere, or on its way: every rule says who checks it. */
  shown: boolean;
  /** Read from the chain. */
  chains: readonly string[];
  /** Not on yet: a signature is missing, or the chain has not said so. */
  waiting: readonly string[];
  /** Couldn't be read right now: nothing is said to be checked there. */
  unread: readonly string[];
  /** On everywhere it can be. */
  everywhere: boolean;
  /** It is off and can be turned on. */
  turnOn?: () => void;
};
const NONE: Protected = {
  shown: false,
  chains: [],
  waiting: [],
  unread: [],
  everywhere: false,
};

export const ProtectedContext = createContext<Protected>(NONE);
export const useProtected = () => useContext(ProtectedContext);

export function protectedBy(
  { protection, standing, setup }: ProtectionFlow,
  readOnly: boolean,
): Protected {
  if (!protection || !standing) return NONE;
  const more = openChains(protection);
  const unread = unreadChains(protection).map(({ chain }) => chain);
  const which = (is: AomiProtectionChain["state"]) =>
    protection.chains
      .filter(({ state }) => state === is)
      .map(({ chain }) => chain);
  return {
    shown:
      unread.length > 0 ||
      protection.chains.some(
        ({ state }) => state !== "off" && state !== "unread",
      ),
    chains: protectedChains(protection),
    waiting: which("waiting"),
    unread,
    everywhere: !more.length,
    turnOn:
      standing.is === "off" && more.length && !readOnly
        ? () => setup()
        : undefined,
  };
}
