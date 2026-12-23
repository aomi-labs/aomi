"use client";

import { cn } from "@/lib/cn";
import { useState } from "react";
import {
  ArchiveIcon,
  ArrowUpRightIcon,
  BoxArrowUpIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CopyIcon,
  PauseIcon,
  PencilSimpleIcon,
  QrCodeIcon,
  ShieldCheckIcon,
} from "@/icons/ui-icons";
import {
  shortAddress,
  type AomiAgentWallet,
  type AomiWalletPolicies,
} from "@aomi-labs/client";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import { aomiButton } from "@/ui/aomi/button";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { SectionHeader } from "@/ui/aomi/section-header";
import { Segmented } from "@/ui/aomi/segmented";
import { StatusPill } from "@/ui/aomi/status-pill";
import { Switch } from "@/ui/aomi/switch";
import { ActionRow } from "@/ui/aomi/action-row";
import { SheetHeader } from "@/wallet/picker/sheet-parts";
import type { WalletFamily } from "@/wallet/types";
import { BrandMark, CopyButton } from "@/account/account-management/controls";
import {
  AGENT_WALLET,
  familyTag,
} from "@/account/account-management/wallet-model";
import { usedLabel } from "@/account/connections/connections-settings";
import { ConnectionAskModes } from "@/account/connections/connection-ask-modes";
import { AgentWalletPolicySummary } from "@/account/policies/wallet-policy-summary";
import { explorerUrl } from "@/thread/explorer-links";
import { AddressQr } from "./address-qr";
import { FamilyLabel } from "./family-label";
import { EVM_NETWORKS, familyName } from "./agent-wallet-model";
import { useRenameWallet, type AgentWalletActions } from "./agent-wallet-row";

/**
 * Account › agent wallet › Manage: its addresses behind one Receive row,
 * every connection with its ask mode on it, how many connections and policies it
 * has with the way to the tabs that manage them, then Send, Rename and Pause
 * as rows, and Archive alone at the bottom.
 * Changes save at once; an ask mode that needs the admin wallet's signature is
 * filed as a policy change, reviewed in Settings › Policies.
 */
export function AgentWalletManage({
  wallet,
  pausedAll,
  pending,
  onClose,
  onSend,
  onRename,
  onPause,
  onArchive,
}: {
  wallet: AomiAgentWallet;
  pausedAll: boolean;
  /** A wallet write is in flight. */
  pending: boolean;
  onClose: () => void;
  onSend: () => void;
  onRename: AgentWalletActions["onRename"];
  onPause: (paused: boolean) => void;
  onArchive: (archive: boolean) => void;
}) {
  const { renameWallet, dialog: renameDialog } = useRenameWallet(onRename);
  const [receive, setReceive] = useState<WalletFamily | null>(null);
  // An ask mode made Instant on a wallet-admin wallet files a rule change instead.
  const [filed, setFiled] = useState<AomiWalletPolicies | null>(null);
  const archived = wallet.archived_at !== null;
  const paused = wallet.paused || pausedAll;
  // Deposits go where the funds live: under on-chain limits that is the
  // policy's operating address, not the key.
  const addresses = wallet.addresses.map((entry) => ({
    ...entry,
    address: entry.operating_address ?? entry.address,
  }));

  if (receive)
    return (
      <SheetStack depth={1} onClose={onClose}>
        <ReceiveStep
          wallet={{ name: wallet.name, addresses }}
          family={receive}
          onFamily={setReceive}
          onBack={() => setReceive(null)}
          onClose={onClose}
        />
      </SheetStack>
    );

  return (
    <SheetStack depth={0} onClose={onClose}>
      <SheetHeader
        leading={
          <BrandMark
            brand={AGENT_WALLET}
            dot={paused ? "off" : "on"}
            dim={paused}
          />
        }
        title={wallet.name}
        description={[
          "Agent wallet",
          wallet.agent ? `made in ${wallet.agent.label}` : null,
          archived
            ? "archived"
            : wallet.last_used_at === null
              ? "not used yet"
              : usedLabel(wallet.last_used_at),
        ]
          .filter(Boolean)
          .join(" · ")}
        onClose={onClose}
      />
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 pb-5">
        {addresses.length ? (
          <ListGroup>
            <div className="hover:bg-aomi-hover has-[[data-row-main]:focus-visible]:ring-aomi-ring relative flex min-h-14 items-center gap-3 px-3.5 transition-colors has-[[data-row-main]:focus-visible]:ring-2 has-[[data-row-main]:focus-visible]:ring-inset">
              {/* The whole row opens Receive; only Copy sits above it. */}
              <button
                type="button"
                data-row-main
                onClick={() => setReceive(addresses[0].family)}
                className="flex min-w-0 flex-1 items-center gap-3 self-stretch py-3 text-left outline-none after:absolute after:inset-0 after:content-['']"
              >
                <span className="text-aomi-muted flex size-8 shrink-0 items-center justify-center">
                  <QrCodeIcon className="size-4.5" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="type-row">Receive</span>
                  <span className="type-address text-aomi-muted truncate">
                    {addresses
                      .map((entry) => shortAddress(entry.address))
                      .join(" · ")}
                    {addresses.length === 1
                      ? ` · ${familyTag(addresses[0].family)}`
                      : null}
                  </span>
                </span>
              </button>
              {/* One address copies at once; with two, Receive lets you pick which. */}
              {addresses.length === 1 ? (
                <CopyButton
                  value={addresses[0].address}
                  label="Copy address"
                  /* z-10: local stacking, the buttons above the row's full-size link. */
                  className="relative z-10"
                />
              ) : (
                <button
                  type="button"
                  aria-label="Copy an address"
                  onClick={() => setReceive(addresses[0].family)}
                  className={cn(
                    aomiButton({ variant: "ghost", size: "icon-sm" }),
                    // z-10: local stacking, above the row's full-size link.
                    "relative z-10",
                  )}
                >
                  <CopyIcon size={14} />
                </button>
              )}
              <CaretRightIcon
                aria-hidden
                className="text-aomi-muted pointer-events-none size-4 shrink-0"
              />
            </div>
          </ListGroup>
        ) : null}

        <ConnectionAskModes
          agentWallet={archived ? undefined : wallet}
          brand="Aomi"
          disabled={paused}
          onClose={archived ? onClose : undefined}
          onPoliciesFiled={setFiled}
        />
        {paused ? (
          <p className="type-meta text-aomi-muted -mt-2 flex items-start gap-1.5">
            <PauseIcon className="mt-px size-3.5 shrink-0" />
            Paused: nothing signs, whatever these say, until you resume.
          </p>
        ) : null}

        {archived ? null : (
          <AgentWalletPolicySummary
            wallet={wallet}
            filed={filed}
            onClose={onClose}
          />
        )}

        <ListGroup>
          <ActionRow
            icon={ArrowUpRightIcon}
            label="Send"
            step
            onClick={onSend}
          />
          {archived ? null : (
            <ActionRow
              icon={PencilSimpleIcon}
              label="Rename"
              step
              onClick={() => renameWallet(wallet)}
            />
          )}
          {archived ? null : (
            <ListRow
              leading={
                <span className="flex size-8 shrink-0 items-center justify-center">
                  <PauseIcon className="text-aomi-muted size-4" />
                </span>
              }
              title={<span className="type-row font-normal">Pause</span>}
              description="Nothing signs until you resume"
              trailing={
                <Switch
                  aria-label={`Pause ${wallet.name}`}
                  checked={wallet.paused}
                  disabled={pending}
                  onCheckedChange={onPause}
                />
              }
            />
          )}
        </ListGroup>

        <ListGroup>
          {archived ? (
            <ActionRow
              icon={BoxArrowUpIcon}
              label="Restore"
              onClick={() => onArchive(false)}
            />
          ) : (
            <ActionRow
              icon={ArchiveIcon}
              label="Archive"
              danger
              onClick={() => onArchive(true)}
            />
          )}
        </ListGroup>
      </div>
      {renameDialog}
    </SheetStack>
  );
}

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      aria-label="Back"
      onClick={onBack}
      className={aomiButton({ variant: "ghost", size: "icon-sm" })}
    >
      <CaretLeftIcon className="size-4" />
    </button>
  );
}

/** Receive: a tab per family (only with two), the QR, the address, its networks. */
export function ReceiveStep({
  wallet,
  family,
  onFamily,
  onBack,
  onClose,
}: {
  wallet: {
    name: string;
    addresses: readonly { family: WalletFamily; address: string }[];
  };
  family: WalletFamily;
  onFamily: (family: WalletFamily) => void;
  onBack: () => void;
  onClose: () => void;
}) {
  const address = wallet.addresses.find((entry) => entry.family === family);
  const explorer = address
    ? explorerUrl(
        family === "evm" ? 1 : "solana:mainnet",
        "address",
        address.address,
      )
    : null;
  return (
    <>
      <SheetHeader
        leading={<BackButton onBack={onBack} />}
        title="Receive"
        description={`${wallet.name} · send only on the networks listed`}
        onClose={onClose}
      />
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-5 pb-5">
        {wallet.addresses.length > 1 ? (
          <Segmented
            label="Address family"
            className="self-center"
            value={family}
            onChange={onFamily}
            options={wallet.addresses.map((entry) => ({
              value: entry.family,
              label: <FamilyLabel family={entry.family} />,
            }))}
          />
        ) : null}
        {address ? (
          <>
            <div className="flex justify-center">
              <AddressQr address={address.address} />
            </div>
            <ListGroup>
              <ListRow
                title={`${familyName(family)} address`}
                description={address.address}
                descriptionMono
                trailing={
                  <>
                    <CopyButton
                      value={address.address}
                      label={`Copy ${familyName(family)} address`}
                    />
                    {explorer ? (
                      <a
                        href={explorer}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="View on explorer"
                        className={aomiButton({
                          variant: "ghost",
                          size: "icon-sm",
                        })}
                      >
                        <ArrowUpRightIcon size={14} />
                      </a>
                    ) : null}
                  </>
                }
              />
            </ListGroup>
            <section className="flex flex-col gap-2">
              <SectionHeader
                title="Same address on"
                detail={
                  family === "evm" ? "every network Aomi supports" : undefined
                }
              />
              <div className="flex flex-wrap gap-1.5">
                {(family === "evm" ? EVM_NETWORKS : ["Solana"]).map((name) => (
                  <StatusPill key={name}>{name}</StatusPill>
                ))}
              </div>
              <p className="type-meta text-aomi-muted flex items-start gap-1.5">
                <ShieldCheckIcon className="mt-px size-3.5 shrink-0" />
                Only send assets on these networks.
              </p>
            </section>
          </>
        ) : null}
      </div>
    </>
  );
}
