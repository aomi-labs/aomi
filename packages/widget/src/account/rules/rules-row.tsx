"use client";

import { useContext, useEffect, useState } from "react";
import type { AomiWalletRules } from "@aomi-labs/client";
import {
  requestSettingsOpen,
  SettingsNavContext,
} from "@/account/settings-events";
import { useShellAomi } from "@/account/transport";
import { ScrollIcon } from "@/icons/ui-icons";
import { ActionRow } from "@/ui/aomi/action-row";
import { tabRules } from "./rules-model";

/** An agent wallet's Manage sheet: how many rules it has, a change that waits
 * for the owner, and the way to Settings › Rules. */
export function RulesRow({
  walletId,
  onClose,
}: {
  walletId: string;
  onClose: () => void;
}) {
  const aomi = useShellAomi();
  const goTo = useContext(SettingsNavContext);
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
      value={
        rules
          ? tabRules(rules.rules, "Active", null).length || undefined
          : undefined
      }
      step
      onClick={() => {
        onClose();
        (goTo ?? requestSettingsOpen)("rules");
      }}
    />
  );
}
