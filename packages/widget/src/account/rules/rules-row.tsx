"use client";

import { useContext, useEffect, useState } from "react";
import { ruleChangePath, type AomiWalletRules } from "@aomi-labs/client";
import { CloseSettingsContext } from "@/account/settings-events";
import { useShellAomi } from "@/account/transport";
import { useApprovalAuthority } from "@/commit/approval-authority";
import { useFrameNavigation } from "@/frame/navigation";
import { ScrollIcon } from "@/icons/ui-icons";
import { ActionRow } from "@/ui/aomi/action-row";
import { ownRules } from "./rules-model";

/** An agent wallet's Manage sheet: how many rules it has, a change that waits
 * for the owner (the row then opens it), and the way to the Rules page. */
export function RulesRow({
  walletId,
  onClose,
}: {
  walletId: string;
  onClose: () => void;
}) {
  const aomi = useShellAomi();
  const closeSettings = useContext(CloseSettingsContext);
  const { navigate } = useFrameNavigation();
  const authority = useApprovalAuthority();
  const [rules, setRules] = useState<AomiWalletRules | null>(null);
  useEffect(() => {
    let live = true;
    aomi.account.rules.get(walletId).then(
      (next) => live && setRules(next),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [aomi, walletId]);
  return (
    <ActionRow
      icon={ScrollIcon}
      label="Rules"
      description={
        rules?.pending ? (
          <span role="status">A change is waiting for approval</span>
        ) : undefined
      }
      value={rules ? ownRules(rules.rules).length || undefined : undefined}
      step
      onClick={() => {
        if (rules?.pending && authority)
          return window.location.assign(ruleChangePath(rules.pending.id));
        onClose();
        closeSettings();
        navigate({ name: "rules", wallet: walletId });
      }}
    />
  );
}
