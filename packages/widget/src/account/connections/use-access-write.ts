"use client";

import { useState } from "react";
import {
  AomiApiError,
  POLICY_ERROR_CODES,
  type AomiAccountConnection,
  type AomiAgentWallet,
  type AomiConnectionWalletsUpdate,
  type AomiAskMode,
  type AomiWalletPolicies,
} from "@aomi-labs/client";
import { useConfirmDialog } from "@/ui/aomi/confirm-dialog";
import { useShellAomi } from "@/account/transport";
import { useRefreshWallets } from "@/account/agent-wallets/use-refresh-wallets";

/**
 * Sets a connection's ask mode on an agent wallet; Instant asks first. While a
 * connection saves, `saving[key]` is the pending change, so the picker
 * moves at once and the server catches up behind it. Render `dialog`.
 *
 * Instant on a wallet whose policy admin is a wallet is refused with 403
 * `rules_signature_required`: the change is filed as a policy change instead,
 * and `onPoliciesFiled` gets the policies it now waits in.
 */
export function useAccessWrite(
  onPoliciesFiled?: (policies: AomiWalletPolicies) => void,
) {
  const aomi = useShellAomi();
  const refresh = useRefreshWallets();
  const { confirm, dialog } = useConfirmDialog();
  const [saving, setSaving] = useState<
    Record<string, AomiConnectionWalletsUpdate["wallets"]>
  >({});
  const [error, setError] = useState<string | null>(null);

  const write = async (
    connection: AomiAccountConnection,
    wallet: Pick<AomiAgentWallet, "id" | "name" | "delegation">,
    askMode: AomiAskMode,
    /** The connection's name in the Instant prompt. */
    title: string,
  ) => {
    const { key } = connection;
    if (saving[key] || wallet.delegation?.ask_only) return;
    if (
      askMode === "instant" &&
      !(await confirm({
        title: "Sign without asking?",
        description: wallet.delegation
          ? [
              `${title} can sign on ${wallet.delegation.name} without asking. You can switch back to Ask at any time.`,
              wallet.delegation.note,
            ]
              .filter(Boolean)
              .join(" ")
          : `${title} can sign with "${wallet.name}" without asking.`,
        confirmLabel: "Turn on",
      }))
    )
      return;
    const change = { id: wallet.id, ask_mode: askMode };
    setSaving((current) => ({ ...current, [key]: [change] }));
    setError(null);
    try {
      const settings = aomi.account.connections;
      // Telegram consent can change other wallets in another tab. PUT replaces
      // the entire list, including archived wallets.
      const latest =
        connection.kind === "telegram"
          ? (await settings.list()).connections.find((row) => row.key === key)
          : connection;
      if (!latest) return setError("This connection is no longer available.");
      await settings.setConnectionWallets(key, {
        wallets: [
          ...latest.wallets
            .filter((entry) => entry.id !== wallet.id)
            .map(({ id, ask_mode }) => ({ id, ask_mode })),
          latest.ask_only ? { id: wallet.id, ask_mode: "ask_aomi" } : change,
        ],
      });
      await refresh();
    } catch (caught) {
      if (
        wallet.delegation ||
        !(caught instanceof AomiApiError) ||
        caught.code !== POLICY_ERROR_CODES.signatureRequired
      )
        return setError("Couldn’t save that. Try again.");
      try {
        const filed = await aomi.account.policy.change(wallet.id, {
          instant: [key],
        });
        if (onPoliciesFiled) onPoliciesFiled(filed.rules);
        else
          setError(
            `Instant on "${wallet.name}" needs its admin wallet to sign. Approve it in Settings.`,
          );
      } catch {
        setError("Couldn’t save that. Try again.");
      }
    } finally {
      setSaving(({ [key]: _, ...rest }) => rest);
    }
  };

  return { write, saving, error, dialog };
}
