"use client";

import type { AomiProtection } from "@aomi-labs/client";
import { DownloadSimpleIcon } from "@/icons/ui-icons";
import { ActionRow } from "@/ui/aomi/action-row";

/** `Savings 2` as `aomi-savings-2.json`. */
export const recoveryFileName = (wallet: string) =>
  `aomi-${
    wallet
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "wallet"
  }.json`;

/** The file the page outside Aomi opens, exactly as the server wrote it. */
function download({ wallet, recovery }: AomiProtection) {
  const url = URL.createObjectURL(
    new Blob([`${JSON.stringify(recovery, null, 2)}\n`], {
      type: "application/json",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = recoveryFileName(wallet.name);
  link.click();
  // Some browsers read it only after the click is over.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Saves what the owner needs to find the wallet again without Aomi. */
export const RecoveryRow = ({ protection }: { protection: AomiProtection }) => (
  <ActionRow
    icon={DownloadSimpleIcon}
    label="Save recovery file"
    description={
      <span className="whitespace-normal">
        With this file you find your wallet again without Aomi.
      </span>
    }
    onClick={() => download(protection)}
  />
);
