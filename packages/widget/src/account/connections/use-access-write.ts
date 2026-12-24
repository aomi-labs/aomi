"use client";

import { useState } from "react";
import {
  AomiApiError,
  RULE_ERROR_CODES,
  type AomiAccountConnection,
  type AomiConnectionWalletsUpdate,
  type AomiAskMode,
} from "@aomi-labs/client";
import { useConfirmDialog } from "@/ui/aomi/confirm-dialog";
import { useShellAomi } from "@/account/transport";
import { approveOwnChange } from "@/account/rules/rule-change-card";
import { rulesFailure } from "@/account/rules/rules-format";
import { useAomiWalletKit } from "@/wallet/context";
import { useRefreshWallets } from "@/account/agent-wallets/use-refresh-wallets";

/**
 * Sets a connection's ask mode on an agent wallet; Instant asks first. While a
 * connection saves, `saving[key]` is the list it will hold, so the picker
 * moves at once and the server catches up behind it. Render `dialog`.
 *
 * Instant on a wallet whose rules admin is a wallet is refused with 403
 * `rules_signature_required`: that wallet then signs it here.
 */
export function useAccessWrite() {
  const aomi = useShellAomi();
  const kit = useAomiWalletKit();
  const refresh = useRefreshWallets();
  const { confirm, dialog } = useConfirmDialog();
  const [saving, setSaving] = useState<
    Record<string, AomiConnectionWalletsUpdate["wallets"]>
  >({});
  const [error, setError] = useState<string | null>(null);

  const write = async (
    connection: AomiAccountConnection,
    wallet: { id: string; name: string },
    askMode: AomiAskMode,
    /** The connection's name in the Instant prompt. */
    title: string,
  ) => {
    const { key } = connection;
    if (saving[key]) return;
    if (
      askMode === "instant" &&
      !(await confirm({
        title: "Sign without asking?",
        description: `Trades from ${title} with "${wallet.name}" will sign without asking.`,
        confirmLabel: "Turn on",
      }))
    )
      return;
    // Archived wallets stay listed too, so a Restore brings their ask modes back.
    const wallets: AomiConnectionWalletsUpdate["wallets"] = [
      ...connection.wallets
        .filter((entry) => entry.id !== wallet.id)
        .map((entry) => ({ id: entry.id, ask_mode: entry.ask_mode })),
      { id: wallet.id, ask_mode: connection.ask_only ? "ask_aomi" : askMode },
    ];
    setSaving((current) => ({ ...current, [key]: wallets }));
    setError(null);
    try {
      await aomi.account.connections.setConnectionWallets(key, { wallets });
      await refresh();
    } catch (caught) {
      if (
        !(caught instanceof AomiApiError) ||
        caught.code !== RULE_ERROR_CODES.signatureRequired
      )
        return setError("Couldn’t save that. Try again.");
      try {
        const { status, rules } = await aomi.account.rules.change(wallet.id, {
          instant: [key],
        });
        if (status === "waiting" && rules.pending)
          await approveOwnChange(aomi, rules.pending, kit);
        await refresh();
      } catch (refused) {
        setError(rulesFailure(refused, "Couldn’t save that. Try again."));
      }
    } finally {
      setSaving(({ [key]: _, ...rest }) => rest);
    }
  };

  return { write, saving, error, dialog };
}
