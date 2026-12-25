"use client";

import { useContext, useEffect, useState } from "react";
import type { AomiWalletPolicies } from "@aomi-labs/client";
import {
  requestSettingsOpen,
  SettingsNavContext,
} from "@/account/settings-events";
import { useShellAomi } from "@/account/transport";
import { ScrollIcon } from "@/icons/ui-icons";
import { ActionRow } from "@/ui/aomi/action-row";
import { activePolicyCount } from "./policy-model";

/**
 * An agent wallet's Manage sheet: how many policies it has, a change that
 * waits for approval, and the way to Settings › Policies.
 */
export function PoliciesRow({
  walletId,
  filed,
  onClose,
}: {
  walletId: string;
  /** Policies another control just filed a change on (an ask mode made Instant). */
  filed?: AomiWalletPolicies | null;
  onClose: () => void;
}) {
  const aomi = useShellAomi();
  const goTo = useContext(SettingsNavContext);
  const [read, setRead] = useState<AomiWalletPolicies | null>(null);
  useEffect(() => {
    let live = true;
    aomi.account.policy.get(walletId).then(
      (next) => live && setRead(next),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [aomi, walletId]);
  // A change filed from this sheet is newer than what was read.
  const policies = filed ?? read;
  return (
    <ActionRow
      icon={ScrollIcon}
      label="Policies"
      description={
        policies?.pending ? (
          <span role="status">A change is waiting for approval</span>
        ) : undefined
      }
      value={policies ? activePolicyCount(policies) || undefined : undefined}
      step
      onClick={() => {
        onClose();
        (goTo ?? requestSettingsOpen)("policies");
      }}
    />
  );
}
