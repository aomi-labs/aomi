"use client";

import { createContext, useContext } from "react";
import type { ProtectionFlow } from "./use-protection-flow";
import { openChains, protectedChains } from "./protection-model";

/** What a rule on the page has to know about its wallet's protection. */
export type Protected = {
  /** On somewhere, or on its way: every rule says who checks it. */
  shown: boolean;
  /** Read from the chain. */
  chains: readonly string[];
  /** Not on yet: a signature is missing, or the chain has not said so. */
  waiting: readonly string[];
  /** On everywhere it can be. */
  everywhere: boolean;
  /** It is off and can be turned on. */
  turnOn?: () => void;
};
const NONE: Protected = {
  shown: false,
  chains: [],
  waiting: [],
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
  return {
    shown: protection.chains.some(({ state }) => state !== "off"),
    chains: protectedChains(protection),
    waiting: protection.chains
      .filter(({ state }) => state === "waiting")
      .map(({ chain }) => chain),
    everywhere: !more.length,
    turnOn:
      standing.is === "off" && more.length && !readOnly
        ? () => setup()
        : undefined,
  };
}
