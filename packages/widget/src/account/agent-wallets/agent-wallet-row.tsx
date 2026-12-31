"use client";

import type { ReactNode } from "react";
import {
  CalendarBlankIcon,
  ClockIcon,
  WarningCircleIcon,
} from "@/icons/ui-icons";
import { ago } from "@/lib/format";
import { walletCapabilities } from "./agent-wallet-model";
import { serviceName, type AomiAgentWallet } from "@aomi-labs/client";
import { useRenameDialog } from "@/ui/aomi/rename-dialog";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import type { WalletFamily } from "@/wallet/types";
import { WalletLine } from "@/account/account-management/wallet-rows";
import { AGENT_WALLET } from "@/account/account-management/wallet-model";
import { PausedMeta } from "@/account/account-management/labels";

/** What a wallet's Manage sheet can do. */
export type AgentWalletActions = {
  onRename: (wallet: AomiAgentWallet, name: string) => Promise<boolean>;
  onPause: (wallet: AomiAgentWallet, paused: boolean) => void;
  onArchive: (wallet: AomiAgentWallet, archived: boolean) => void;
};

/** Opens the Rename dialog for an agent wallet. */
export function useRenameWallet(onRename: AgentWalletActions["onRename"]): {
  renameWallet: (wallet: AomiAgentWallet) => void;
  dialog: ReactNode;
} {
  const { rename, dialog } = useRenameDialog();
  return {
    renameWallet: (wallet) =>
      rename({
        title: "Rename agent wallet",
        description:
          "Only you see this name. Agents and chats show it when they ask to use the wallet.",
        value: wallet.name,
        onSave: (name) => onRename(wallet, name),
      }),
    dialog,
  };
}

/** One agent wallet, or an exchange's trading key, on one line. */
export function AgentWalletRow({
  wallet,
  rows,
  owner,
  pausedAll,
  pending,
  stopped = [],
  onManage,
}: {
  wallet: AomiAgentWallet;
  /** The kit's rows for its addresses; they carry which one is in use. */
  rows: WalletRow[];
  /** A trading key's wallet, by its name in the account. */
  owner?: string;
  pausedAll: boolean;
  pending: string | null;
  /** Families where no wallet is made for now. */
  stopped?: readonly WalletFamily[];
  onManage: () => void;
}) {
  const paused = wallet.paused || pausedAll;
  const { delegation, last_used_at: used } = wallet;
  const { attention } = walletCapabilities(wallet);
  return (
    <div data-agent-wallet={wallet.id} data-paused={paused || undefined}>
      <WalletLine
        rows={rows}
        name={delegation ? serviceName(delegation) : wallet.name}
        brand={delegation ?? AGENT_WALLET}
        making={Object.fromEntries(
          (wallet.pending ?? []).map((family) => [
            family,
            stopped.includes(family) ? "Stopped for now" : "Being made…",
          ]),
        )}
        note={
          delegation
            ? `Trades for ${owner}`
            : wallet.agent && `Made in ${wallet.agent.label}`
        }
        minorNote={!delegation}
        status={
          attention ? (
            { Icon: WarningCircleIcon, label: attention }
          ) : paused ? (
            <PausedMeta />
          ) : (
            {
              Icon: ClockIcon,
              label: used === null ? "Not used yet" : `Used ${ago(used)}`,
            }
          )
        }
        detail={
          delegation && !attention ? (
            <span className="type-meta text-aomi-muted flex w-[212px] shrink-0 items-center gap-1.5 @max-lg:hidden">
              <CalendarBlankIcon aria-hidden className="-ml-1 size-3.5" />
              Until{" "}
              {new Date(delegation.expires_at_ms).toLocaleDateString(
                undefined,
                { dateStyle: "medium" },
              )}
            </span>
          ) : undefined
        }
        dim={paused || Boolean(attention)}
        busy={pending === `agent:${wallet.id}`}
        pending={pending}
        onOpen={onManage}
      />
    </div>
  );
}
