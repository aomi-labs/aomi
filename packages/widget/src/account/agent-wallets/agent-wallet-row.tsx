"use client";

import type { ReactNode } from "react";
import {
  ArchiveIcon,
  BoxArrowUpIcon,
  PauseIcon,
  PencilSimpleIcon,
  PlayIcon,
  SlidersHorizontalIcon,
} from "@/icons/ui-icons";
import { serviceName } from "@/icons/service-mark";
import { walletCapabilities } from "./agent-wallet-model";
import { shortAddress, type AomiAgentWallet } from "@aomi-labs/client";
import { useRenameDialog } from "@/ui/aomi/rename-dialog";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import type { MenuItem } from "@/account/account-management/controls";
import { WalletLine } from "@/account/account-management/wallet-rows";
import { AGENT_WALLET } from "@/account/account-management/wallet-model";
import { PausedMeta } from "@/account/account-management/labels";

/** What a wallet's ⋯ menu and Manage sheet can do. */
export type AgentWalletActions = {
  onManage: (wallet: AomiAgentWallet) => void;
  onRename: (wallet: AomiAgentWallet, name: string) => Promise<boolean>;
  onPause: (wallet: AomiAgentWallet, paused: boolean) => void;
  onArchive: (wallet: AomiAgentWallet, archived: boolean) => void;
};

/** The ⋯ items every agent wallet row shares: Manage, Rename, Pause, Archive. */
function agentWalletItems(
  wallet: AomiAgentWallet,
  actions: AgentWalletActions,
  rename: () => void,
): MenuItem[] {
  const archived = wallet.archived_at !== null;
  const can = walletCapabilities(wallet);
  const items: MenuItem[] = [
    {
      label: "Manage",
      icon: SlidersHorizontalIcon,
      onSelect: () => actions.onManage(wallet),
    },
  ];
  if (can.rename)
    items.push({ label: "Rename", icon: PencilSimpleIcon, onSelect: rename });
  if (can.pause)
    items.push(
      wallet.paused
        ? {
            label: "Resume",
            icon: PlayIcon,
            onSelect: () => actions.onPause(wallet, false),
          }
        : {
            label: "Pause",
            icon: PauseIcon,
            onSelect: () => actions.onPause(wallet, true),
          },
    );
  if (can.archive)
    items.push(
      archived
        ? {
            label: "Restore",
            icon: BoxArrowUpIcon,
            onSelect: () => actions.onArchive(wallet, false),
          }
        : {
            label: "Archive",
            icon: ArchiveIcon,
            danger: true,
            onSelect: () => actions.onArchive(wallet, true),
          },
    );
  return items;
}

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

/** One agent wallet: its EVM and SVM addresses, Paused, and its ⋯ menu. */
export function AgentWalletRow({
  wallet,
  rows,
  pausedAll,
  pending,
  onActivate,
  ...actions
}: AgentWalletActions & {
  wallet: AomiAgentWallet;
  /** The kit's rows for its addresses; they carry Active and the pick. */
  rows: WalletRow[];
  pausedAll: boolean;
  pending: string | null;
  onActivate?: (rows: WalletRow[]) => void;
}) {
  const { renameWallet, dialog } = useRenameWallet(actions.onRename);
  const paused = wallet.paused || pausedAll;
  const { delegation } = wallet;
  const { attention } = walletCapabilities(wallet);
  return (
    <div
      data-agent-wallet={wallet.id}
      data-paused={paused || undefined}
      className="border-aomi-border border-t [[data-band]+&]:border-t-0 [[data-band]+*>&]:border-t-0"
    >
      <WalletLine
        rows={rows}
        name={wallet.name}
        title={delegation ? serviceName(delegation) : undefined}
        brand={delegation ?? AGENT_WALLET}
        state={
          attention ? (
            <span className="type-meta text-aomi-muted">{attention}</span>
          ) : paused ? (
            <PausedMeta />
          ) : null
        }
        dim={paused || Boolean(attention)}
        onSelect={delegation ? () => actions.onManage(wallet) : undefined}
        detail={
          delegation ? (
            <span
              className="type-meta text-aomi-muted truncate"
              title={delegation.owner}
            >
              Owner {shortAddress(delegation.owner)}
              {delegation.account && ` · Account ${delegation.account}`}
            </span>
          ) : undefined
        }
        items={agentWalletItems(wallet, actions, () => renameWallet(wallet))}
        busy={pending === `agent:${wallet.id}`}
        pending={pending}
        onActivate={wallet.archived_at === null ? onActivate : undefined}
      />
      {dialog}
    </div>
  );
}
