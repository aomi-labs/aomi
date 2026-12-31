"use client";

import { useContext } from "react";
import { ruleChangePath } from "@aomi-labs/client";
import { CloseSettingsContext } from "@/account/settings-events";
import { useShellAomi } from "@/account/transport";
import { useApprovalAuthority } from "@/commit/approval-authority";
import { useFrameNavigation } from "@/frame/navigation";
import { ScrollIcon } from "@/icons/ui-icons";
import { ActionRow } from "@/ui/aomi/action-row";
import { useRules } from "./use-rules";

/** An agent wallet's Manage sheet: how many rules it has, a change that waits
 * for the owner (the row then opens it), and the way to the Rules page. */
export function RulesRow({
  walletId,
  onClose,
}: {
  walletId: string;
  onClose: () => void;
}) {
  const closeSettings = useContext(CloseSettingsContext);
  const { navigate } = useFrameNavigation();
  const authority = useApprovalAuthority();
  const { rules: read } = useRules(useShellAomi(), walletId);
  const rules = read === "failed" ? undefined : read;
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
