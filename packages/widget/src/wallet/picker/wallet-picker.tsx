"use client";

import { lazy, useContext, useEffect } from "react";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import { useWalletPicker, type SheetPurpose } from "./wallet-picker-context";
import { WalletSignInOptionsContext } from "@/wallet/picker/picker-context";
import { ChooseStep } from "./choose-step";
import { ChainStep, WalletStep } from "./wallet-step";
import { MergeStep } from "./merge-step";

// Only "Add a wallet" opens it, so it loads only then. The list stays up until
// it is here: `newAgentWallet` moves on in a transition.
const loadNewAgentWallet = () =>
  import("@/account/agent-wallets/new-agent-wallet").then((module) => ({
    default: module.NewAgentWalletStep,
  }));
const NewAgentWalletStep = lazy(loadNewAgentWallet);

/** The wallet sheet: sign in, add a wallet, verify, switch, merge. */
export function WalletPicker({
  backdrop,
  purpose: currentPurpose,
}: { backdrop?: boolean; purpose?: SheetPurpose } = {}) {
  const { sheet, flow, open, purpose } = useWalletPicker();
  const hostOptions = useContext(WalletSignInOptionsContext);

  // Warm the provider SDKs as the sheet opens, so a click can open login at once.
  useEffect(() => {
    if (open) for (const option of hostOptions) option.preload?.();
  }, [hostOptions, open]);
  const adding = sheet.step === "choose" && sheet.mode === "add";
  useEffect(() => {
    if (adding) void loadNewAgentWallet().catch(() => {});
  }, [adding]);

  if (sheet.step === "closed") return null;

  return (
    <SheetStack
      depth={sheet.step === "choose" ? 0 : sheet.step === "chain" ? 1 : 2}
      onClose={flow.close}
      backdrop={backdrop}
    >
      {sheet.step === "choose" ? (
        <ChooseStep
          mode={sheet.mode}
          error={sheet.error}
          flow={flow}
          purpose={
            sheet.mode === "sign-in" ? (currentPurpose ?? purpose) : undefined
          }
        />
      ) : sheet.step === "chain" ? (
        <ChainStep brand={sheet.brand} flow={flow} />
      ) : sheet.step === "agent" ? (
        <NewAgentWalletStep onDone={flow.close} onClose={flow.close} />
      ) : sheet.step === "merge" ? (
        <MergeStep sheet={sheet} flow={flow} />
      ) : (
        <WalletStep sheet={sheet} flow={flow} />
      )}
    </SheetStack>
  );
}
