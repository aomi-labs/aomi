"use client";

import { createContext, useEffect, useRef } from "react";

/** Settings modal tabs. */
export type SettingsTab = "general" | "account" | "connections" | "usage";

export type OpenSettings = (tab: SettingsTab) => void;

/** Switches the open Settings modal to a tab; null outside it. */
export const SettingsNavContext = createContext<OpenSettings | null>(null);

/** Closes the open Settings modal, for a control that leaves for a page. */
export const CloseSettingsContext = createContext<() => void>(() => {});

const OPEN_SETTINGS_EVENT = "aomi:open-settings";

/** Ask the host that owns SettingsModal to open it on `tab`. */
export const requestSettingsOpen: OpenSettings = (detail) => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail }));
};

/** Host side of `requestSettingsOpen`: mount once next to SettingsModal. */
export function useSettingsOpenRequest(onOpen: OpenSettings) {
  const handler = useRef(onOpen);
  handler.current = onOpen;
  useEffect(() => {
    const open = (event: Event) =>
      handler.current((event as CustomEvent<SettingsTab>).detail);
    window.addEventListener(OPEN_SETTINGS_EVENT, open);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, open);
  }, []);
}
