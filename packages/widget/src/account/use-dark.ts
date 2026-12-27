"use client";

import { useCallback, useSyncExternalStore } from "react";
import { useShellTransport } from "./transport";

/** Whether the app shows its dark theme now. The server doesn't know: light. */
export function useDark() {
  const { themeRoot } = useShellTransport();
  const subscribe = useCallback(
    (changed: () => void) => {
      const observer = new MutationObserver(changed);
      observer.observe(themeRoot ?? document.documentElement, {
        attributeFilter: ["class"],
      });
      return () => observer.disconnect();
    },
    [themeRoot],
  );
  return useSyncExternalStore(
    subscribe,
    () => (themeRoot ?? document.documentElement).classList.contains("dark"),
    () => false,
  );
}
