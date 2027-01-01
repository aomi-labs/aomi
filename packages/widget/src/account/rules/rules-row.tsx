"use client";

import { useContext } from "react";
import { ruleChangePath, type AomiRules } from "@aomi-labs/client";
import { CloseSettingsContext } from "@/account/settings-events";
import { useApprovalAuthority } from "@/commit/approval-authority";
import { useFrameNavigation } from "@/frame/navigation";
import { ScrollIcon } from "@/icons/ui-icons";
import { ActionRow } from "@/ui/aomi/action-row";

/** An agent wallet's Manage sheet: how many rules it has, a change that waits
 * for the owner (the row then opens it), and the way to the Rules page. */
export function RulesRow({
  walletId,
  rules,
  onClose,
}: {
  walletId: string;
  /** Left out until they are read. */
  rules: AomiRules | undefined;
  onClose: () => void;
}) {
  const closeSettings = useContext(CloseSettingsContext);
  const { navigate } = useFrameNavigation();
  const authority = useApprovalAuthority();
  const waiting = rules?.waiting;
  return (
    <ActionRow
      icon={ScrollIcon}
      label="Rules"
      description={
        waiting ? (
          <span role="status">A change is waiting for you</span>
        ) : undefined
      }
      value={
        rules
          ? rules.rules.everywhere.length +
              rules.rules.apps.length +
              rules.rules.addresses.length || undefined
          : undefined
      }
      step
      onClick={() => {
        if (waiting && authority)
          return window.location.assign(ruleChangePath(waiting.id));
        onClose();
        closeSettings();
        navigate({ name: "rules", wallet: walletId });
      }}
    />
  );
}
