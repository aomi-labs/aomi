"use client";

import { Notice } from "@/ui/aomi/notice";
import { cn } from "@/lib/cn";
import { lazy, Suspense, useState } from "react";
import type { AomiAgentWallet } from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { AomiButton } from "@/ui/aomi/button";
import { ConfirmDialog } from "@/ui/aomi/confirm-dialog";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { useShellAomi } from "@/account/transport";
import { agentWalletsQuery } from "@/account/account-queries";
import { Divider } from "@/account/account-management/controls";
import { AgentWalletRow, type AgentWalletActions } from "./agent-wallet-row";
import {
  holdsFunds,
  shownWallets,
  walletCapabilities,
  walletRows,
} from "./agent-wallet-model";
import { useRefreshWallets } from "./use-refresh-wallets";
import { plural } from "@/lib/format";
import { Fold, FoldCaret } from "@/ui/aomi/fold";
import { LiveRows } from "@/ui/aomi/live-rows";

// Opened on demand, so they (and the QR encoder) load only then.
const AgentWalletManage = lazy(() =>
  import("./agent-wallet-manage").then((module) => ({
    default: module.AgentWalletManage,
  })),
);
const AgentWalletWithdraw = lazy(() =>
  import("./agent-wallet-withdraw").then((module) => ({
    default: module.AgentWalletWithdraw,
  })),
);

type Sheet =
  | { kind: "manage" | "withdraw"; wallet: AomiAgentWallet }
  | { kind: "archive"; wallet: AomiAgentWallet; funded: boolean };

const ERRORS: Record<string, string> = {
  rule_version_conflict:
    "Your agent wallets changed in another tab. Try again.",
  portal_session_required: "Sign in on Aomi to change agent wallets.",
};

/**
 * Settings › Account › Agent wallets: the band at the bottom of Wallets &
 * access. The three most recently used wallets (the active one always in),
 * "Show all N" under them to list the rest in place, and archived ones
 * collapsed.
 */
export function AgentWalletsSection({
  rows,
  pending: kitPending,
  onActivate,
}: {
  /** The wallet kit's rows; agent rows carry Active and the pick. */
  rows: readonly WalletRow[];
  /** A wallet-kit step in flight (activating a row). */
  pending: string | null;
  onActivate?: (rows: WalletRow[]) => void;
}) {
  const aomi = useShellAomi();
  const query = useDisplayQuery(agentWalletsQuery(aomi, true));
  const refresh = useRefreshWallets();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [allOpen, setAllOpen] = useState(false);
  const data = query.data;
  const pending = busy ?? kitPending;

  const run = async (key: string, write: () => Promise<unknown>) => {
    if (pending) return false;
    setBusy(key);
    setError(null);
    try {
      await write();
      await refresh();
      return true;
    } catch (cause) {
      const code = (cause as { code?: string }).code ?? "";
      setError(
        code === "agent_wallet_busy"
          ? "This wallet has an action in progress. Try again once it settles."
          : (ERRORS[code] ?? "Couldn’t save that. Try again."),
      );
      return false;
    } finally {
      setBusy(null);
    }
  };
  const update = (
    wallet: AomiAgentWallet,
    change: Parameters<typeof aomi.account.wallets.updateAgentWallet>[1],
  ) =>
    run(`agent:${wallet.id}`, () =>
      aomi.account.wallets.updateAgentWallet(wallet.id, change),
    );
  const resumeAll = () =>
    void run("agent:all", () => aomi.account.wallets.pauseAll(false));
  const archive = async (wallet: AomiAgentWallet) => {
    if (pending || !walletCapabilities(wallet).archive) return;
    setBusy(`agent:${wallet.id}`);
    const balances = await Promise.all(
      wallet.addresses.map(({ family }) =>
        aomi.account.wallets
          .agentWalletBalances(wallet.id, family)
          .catch(() => ({ networks: [] })),
      ),
    );
    setBusy(null);
    setSheet({ kind: "archive", wallet, funded: holdsFunds(balances) });
  };

  const actions: AgentWalletActions = {
    onManage: (wallet) => {
      setError(null);
      setSheet({ kind: "manage", wallet });
    },
    onRename: (wallet, name) => update(wallet, { name }),
    onPause: (wallet, paused) => void update(wallet, { paused }),
    onArchive: (wallet, archived) =>
      void (archived ? archive(wallet) : update(wallet, { archived: false })),
  };

  if (!data && !query.isError) return null;
  if (!data)
    return (
      <div data-agent-wallets>
        <Divider title="Agent wallets" detail="Hosted by Aomi" />
        <p className="type-control text-aomi-muted px-4 py-3">
          Couldn’t load your agent wallets.
        </p>
      </div>
    );

  const live = data.wallets.filter((wallet) => wallet.archived_at === null);
  // An archived wallet without a key can never be restored, so it shows only
  // for the vault its owner can still empty.
  const archived = data.wallets.filter(
    (wallet) =>
      wallet.archived_at !== null &&
      (wallet.addresses.length > 0 || wallet.vaults?.length),
  );
  const shown = shownWallets(live, (wallet) =>
    walletRows(wallet, rows).some((row) => row.active),
  );
  const more = live.filter((wallet) => !shown.includes(wallet));
  const row = (wallet: AomiAgentWallet) => (
    <AgentWalletRow
      key={wallet.id}
      wallet={wallet}
      rows={walletRows(wallet, rows)}
      pausedAll={data.pause_all}
      pending={pending}
      onActivate={onActivate}
      {...actions}
    />
  );
  const current = data.wallets.find((wallet) => wallet.id === sheet?.wallet.id);

  return (
    <div data-agent-wallets data-paused={data.pause_all || undefined}>
      <Divider
        title="Agent wallets"
        detail={
          data.pause_all
            ? "All paused, nothing signs"
            : "Aomi signs, inside your policies"
        }
        action={
          // An account paused as a whole can still resume.
          data.pause_all ? (
            <AomiButton
              variant="ghost"
              size="sm"
              busy={busy === "agent:all"}
              disabled={pending !== null}
              onClick={resumeAll}
            >
              Resume all
            </AomiButton>
          ) : undefined
        }
      />
      {error && sheet?.kind !== "manage" ? (
        <Notice className="m-3">{error}</Notice>
      ) : null}
      <LiveRows>{shown.map(row)}</LiveRows>
      <Fold open={allOpen && more.length > 0}>{more.map(row)}</Fold>
      {more.length ? (
        <button
          type="button"
          aria-expanded={allOpen}
          onClick={() => setAllOpen((open) => !open)}
          className="border-aomi-border text-aomi-accent-strong hover:bg-aomi-hover type-control focus-visible:ring-aomi-ring flex min-h-11 w-full items-center justify-center border-t font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset"
        >
          {allOpen ? "Show fewer" : `Show all ${live.length} agent wallets`}
          <FoldCaret open={allOpen} className="ml-1.5 text-current" />
        </button>
      ) : null}
      {!live.length ? (
        <p className="type-control text-aomi-muted px-4 py-3">None yet</p>
      ) : null}
      {archived.length ? (
        <>
          <button
            type="button"
            aria-expanded={archivedOpen}
            onClick={() => setArchivedOpen((open) => !open)}
            className="border-aomi-border bg-aomi-surface hover:bg-aomi-hover focus-visible:ring-aomi-ring flex w-full items-baseline gap-2 border-t px-4 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset"
          >
            <span className="type-meta text-aomi-fg font-medium">Archived</span>
            <span className="type-meta text-aomi-muted truncate">
              {plural(archived.length, "wallet")} · hidden from chats and
              connections
            </span>
            <FoldCaret open={archivedOpen} className="ml-auto self-center" />
          </button>
          <Fold open={archivedOpen}>{archived.map(row)}</Fold>
        </>
      ) : null}

      <Suspense fallback={null}>
        {sheet?.kind === "manage" && current ? (
          <AgentWalletManage
            wallet={current}
            rows={rows}
            error={error}
            pausedAll={data.pause_all}
            pending={pending !== null}
            onClose={() => setSheet(null)}
            onSend={() => setSheet({ kind: "withdraw", wallet: current })}
            onRename={actions.onRename}
            onPause={(paused) => actions.onPause(current, paused)}
            onArchive={(archive) => actions.onArchive(current, archive)}
            onDisconnect={() => void update(current, { disconnect: true })}
          />
        ) : null}
        {sheet?.kind === "withdraw" &&
        current &&
        walletCapabilities(current).funds ? (
          <AgentWalletWithdraw
            wallet={current}
            rows={rows}
            onClose={() => setSheet(null)}
          />
        ) : null}
      </Suspense>
      {sheet?.kind === "archive" ? (
        <ConfirmDialog
          open
          title={`Archive "${sheet.wallet.name}"?`}
          description="It’s hidden and can’t sign. Restore it any time."
          confirmLabel="Archive"
          onOpenChange={(open) => !open && setSheet(null)}
          onConfirm={() =>
            void update(sheet.wallet, { archived: true }).then(() =>
              setSheet(null),
            )
          }
        >
          {sheet.funded ? (
            <div className="rounded-control bg-aomi-surface-2 flex items-center justify-between gap-3 px-3 py-2.5">
              <span className="type-meta text-aomi-muted">
                It still holds funds. Send keeps working after you archive.
              </span>
              <AomiButton
                size="sm"
                onClick={() =>
                  setSheet({ kind: "withdraw", wallet: sheet.wallet })
                }
              >
                Send first
              </AomiButton>
            </div>
          ) : null}
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
