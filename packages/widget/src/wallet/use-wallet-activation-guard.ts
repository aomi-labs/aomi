"use client";

import { useCallback } from "react";
import { useOptionalAomiRuntime } from "@aomi-labs/react";

export function useWalletActivationGuard(): () => boolean {
  const runtime = useOptionalAomiRuntime();

  return useCallback(() => {
    if (!runtime?.hasBlockingActions) {
      return true;
    }

    runtime.showNotification({
      type: "wallet",
      title: "Finish the pending action",
      message: runtime.pendingActions.some(
        (action) => action.request.type === "user_input",
      )
        ? "Answer or skip the question before switching wallets or networks."
        : "Sign or reject the current request before switching wallets or networks.",
    });
    return false;
  }, [runtime]);
}
