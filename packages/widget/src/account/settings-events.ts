"use client";

import { createContext, useEffect, useRef } from "react";

/**
 * Settings modal tabs; `policy` is the Safety tab and `policies` the agent
 * wallets' policies.
 */
export type SettingsTab =
  | "general"
  | "account"
  | "connections"
  | "notifications"
  | "policies"
  | "policy"
  | "usage";

/**
 * A link into Settings › Policies (`?settings=policies&wallet=&policy=`): the
 * agent wallet's id and, to point at one policy, its id.
 */
export type PolicyFocus = { wallet: string; policy?: string };

/** Switches the open Settings modal to `tab`; null outside it. */
export const SettingsNavContext = createContext<
  ((tab: SettingsTab) => void) | null
>(null);

const OPEN_SETTINGS_EVENT = "aomi:open-settings";

/** Ask the host that owns SettingsModal to open it on `tab`. */
export function requestSettingsOpen(tab: SettingsTab) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<SettingsTab>(OPEN_SETTINGS_EVENT, { detail: tab }),
  );
}

/** Host side of `requestSettingsOpen`: mount once next to SettingsModal. */
export function useSettingsOpenRequest(onOpen: (tab: SettingsTab) => void) {
  const handler = useRef(onOpen);
  handler.current = onOpen;
  useEffect(() => {
    const open = (event: Event) =>
      handler.current((event as CustomEvent<SettingsTab>).detail);
    window.addEventListener(OPEN_SETTINGS_EVENT, open);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, open);
  }, []);
}
