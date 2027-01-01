"use client";

import { useCallback } from "react";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import { useAomiWalletKit } from "@/wallet/context";

export function useWalletActivationGuard(): () => boolean {
  const runtime = useOptionalAomiRuntime();
  const { accountStatus, accountUser } = useAomiWalletKit();
  const signedOut = accountStatus === "ready" && !accountUser;

  return useCallback(() => {
    if (!runtime?.hasBlockingActions) {
      return true;
    }
    const questions = new Set(
      runtime.pendingActions.flatMap(({ id, request }) =>
        request.type === "user_input" ? [id] : [],
      ),
    );
    // A question needs no wallet, so it can wait while a guest signs in. The
    // runtime ends it once the account loads the chat.
    if (
      signedOut &&
      questions.size > 0 &&
      questions.size === runtime.pendingActions.length &&
      [...runtime.actionAttempts.keys()].every((id) => questions.has(id))
    ) {
      return true;
    }

    runtime.showNotification({
      type: "wallet",
      title: "Finish the pending action",
      message: questions.size
        ? "Answer or skip the question before switching wallets or networks."
        : "Approve or reject the current action before switching wallets or networks.",
    });
    return false;
  }, [runtime, signedOut]);
}
