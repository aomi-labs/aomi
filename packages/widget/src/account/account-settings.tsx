"use client";

import { useMemo, useRef, useState } from "react";
import { shortAddress } from "@aomi-labs/client";
import { useAomiDisplayCache, useDisplayQuery } from "@aomi-labs/react";
import { signOutAndDisconnect } from "@/wallet/account/sign-out";
import { useAomiWalletKit } from "@/wallet/context";
import { useConfirmDialog } from "@/ui/aomi/confirm-dialog";
import { LoadingRows } from "@/ui/aomi/loading-pane";
import { AccountManagement } from "@/account/account-management/account-management";
import { agentWalletsQuery } from "@/account/account-queries";
import { AgentWalletsSection } from "@/account/agent-wallets/agent-wallets-section";
import { providerName } from "@/account/account-management/wallet-model";
import {
  providerEmailDisplayHint,
  visibleSignInMethods,
} from "@/wallet/account-presentation";
import { tierLabel, useAccountOverview } from "./account-overview";
import { useShellAomi } from "./transport";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { formatMonth, plural } from "@/lib/format";

/** Settings › Account is the canonical account, wallet, and signing surface. */
export function AccountSettings({ onClose }: { onClose?: () => void } = {}) {
  const adapter = useAomiWalletKit();
  const aomi = useShellAomi();
  const cache = useAomiDisplayCache();
  const overview = useAccountOverview();
  const signedIn = Boolean(adapter.accountUser && !adapter.accountGuest);
  const agentQuery = useDisplayQuery({
    ...agentWalletsQuery(aomi, true),
    enabled: signedIn,
  });
  const pendingRef = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const { confirm, dialog } = useConfirmDialog();

  const signInMethods = useMemo(
    () => visibleSignInMethods(adapter.accountLinkedAccounts ?? []),
    [adapter.accountLinkedAccounts],
  );
  const displayEmailHint = adapter.accountUser
    ? providerEmailDisplayHint(
        adapter.identity,
        adapter.accountLinkedAccounts ?? [],
      )
    : undefined;

  const run = async (
    key: string,
    action: () => Promise<unknown>,
    refresh = true,
  ): Promise<boolean> => {
    if (pendingRef.current) return false;
    pendingRef.current = true;
    setPending(key);
    setActionError(null);
    try {
      await action();
      if (refresh && cache)
        await Promise.all(
          (["profile", "account-wallets"] as const).map((resource) =>
            cache.client.invalidateQueries({ queryKey: cache.key(resource) }),
          ),
        );
      return true;
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : "Something went wrong.",
      );
      return false;
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  };

  const disconnect = adapter.disconnect;
  const unlinkWallet = adapter.unlinkLinkedWallet;
  const unlinkLogin = adapter.unlinkLinkedAccount;
  const renameWallet = adapter.updateLinkedWallet;
  const activateWallet = adapter.activateWallet;
  // A wallet is used on every family it has. The first address that needs a
  // step in the wallet opens its sheet, and the rest wait.
  const pickWallet =
    activateWallet &&
    ((rows: WalletRow[]) =>
      void run(
        `activate:${rows[0]!.key}`,
        async () => {
          for (const row of rows)
            if ((await activateWallet(row.key)) !== "active") return;
        },
        false,
      ));

  // Grey rows until the agent wallets answer, then everything at once.
  if (signedIn && agentQuery.isPending)
    return <LoadingRows label="Loading your account" rows={5} />;

  return (
    <div className="flex flex-col">
      <AccountManagement
        user={adapter.accountUser}
        plan={overview ? tierLabel(overview.user.tier) : undefined}
        memberSince={
          overview?.user.created_at
            ? formatMonth(overview.user.created_at)
            : undefined
        }
        displayEmailHint={displayEmailHint}
        rows={adapter.wallets}
        unlinked={adapter.unlinkedWallet}
        signInMethods={signInMethods}
        loginSubject={adapter.identity.walletProviderSubject}
        pending={pending}
        error={actionError}
        onRenameAccount={
          adapter.updateAccount
            ? async (displayName) => {
                await run("account:rename", () =>
                  adapter.updateAccount!({ displayName: displayName || null }),
                );
              }
            : undefined
        }
        onAddWallet={adapter.openAddWallet && (() => adapter.openAddWallet?.())}
        onActivate={pickWallet}
        onVerify={adapter.openVerify}
        onRename={
          renameWallet
            ? (rows, label) =>
                run(`rename:${rows[0]!.key}`, () =>
                  Promise.all(
                    rows.map((row) =>
                      renameWallet({ walletId: row.linkedWalletId!, label }),
                    ),
                  ),
                )
            : undefined
        }
        onDisconnect={
          disconnect
            ? (rows) =>
                void run(`disconnect:${rows[0]!.key}`, async () => {
                  for (const row of rows)
                    await disconnect(
                      row.family === "evm" && row.connectionId
                        ? { accountId: row.connectionId }
                        : { family: row.family },
                    );
                })
            : undefined
        }
        onRemove={
          unlinkWallet
            ? async (rows) => {
                const confirmed = await confirm({
                  title: "Remove from account?",
                  description: `${rows.map((row) => shortAddress(row.address)).join(" and ")} ${rows.length > 1 ? "stop" : "stops"} signing you in to this account. The wallet and its funds are not affected.`,
                  confirmLabel: "Remove",
                  tone: "danger",
                });
                if (!confirmed) return;
                await run(`remove:${rows[0]!.key}`, async () => {
                  for (const row of rows)
                    await unlinkWallet(row.linkedWalletId!);
                });
              }
            : undefined
        }
        onSignOutProvider={
          disconnect
            ? (group) => {
                const connectionId = group.rows
                  .map((row) => row.connectionId)
                  .find(Boolean);
                if (!connectionId) return;
                void run(`provider:${group.key}`, () =>
                  disconnect({
                    accountId: connectionId,
                    providerSignOut: true,
                  }),
                );
              }
            : undefined
        }
        onRemoveLogin={
          unlinkLogin
            ? async (identity, group) => {
                const name = providerName(group.provider);
                const confirmed = await confirm({
                  title: `Remove ${name} from account?`,
                  description: group.rows.length
                    ? `You can no longer sign in with ${name}, and its ${plural(group.rows.length, "address is", "addresses are")} removed too.`
                    : `You can no longer sign in to this account with ${name}.`,
                  confirmLabel: "Remove",
                  tone: "danger",
                });
                if (!confirmed) return;
                await run(`remove-login:${group.key}`, () =>
                  unlinkLogin(identity.id),
                );
              }
            : undefined
        }
        agentWallets={
          signedIn ? (
            <AgentWalletsSection rows={adapter.wallets} pending={pending} />
          ) : undefined
        }
        onSignOut={() => {
          void run("signout", () => signOutAndDisconnect(adapter), false).then(
            (ok) => {
              if (ok) onClose?.();
            },
          );
        }}
        onDeleteAccount={
          adapter.deleteAccount
            ? async () => {
                const confirmed = await confirm({
                  title: "Delete this Aomi account?",
                  description: "This can’t be undone.",
                  confirmLabel: "Delete account",
                  tone: "danger",
                });
                if (!confirmed) return;
                let deleted = false;
                await run(
                  "account:delete",
                  async () => {
                    await adapter.deleteAccount!();
                    deleted = true;
                    await adapter.disconnect?.({ family: "all" });
                  },
                  false,
                );
                if (deleted) onClose?.();
              }
            : undefined
        }
      />
      {dialog}
    </div>
  );
}
