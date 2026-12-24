"use client";

import { ConfirmDialog } from "@/ui/aomi/confirm-dialog";
import { shortAddress } from "@/lib/format";

export function DisconnectConfirmDialog({
  open,
  mode,
  address,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  mode: "signout" | "disconnect";
  address?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const signingOut = mode === "signout";
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => !next && onCancel()}
      onConfirm={onConfirm}
      closeOnConfirm={false}
      busy={busy}
      title={signingOut ? "Sign out of Aomi?" : "Disconnect wallet?"}
      description={
        signingOut
          ? "Ends your Aomi account session and disconnects wallets from this browser."
          : `Stops using ${address ? shortAddress(address) : "this wallet"} in Aomi. Your Aomi account stays signed in.`
      }
      confirmLabel={signingOut ? "Sign out" : "Disconnect"}
      busyLabel={signingOut ? "Signing out…" : "Disconnecting…"}
    />
  );
}
