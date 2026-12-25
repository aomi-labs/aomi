"use client";

import { SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { useState } from "react";
import {
  ArchiveIcon,
  ArrowUpRightIcon,
  BoxArrowUpIcon,
  PauseIcon,
  PencilSimpleIcon,
  QrCodeIcon,
  ShieldCheckIcon,
  ArrowSquareOutIcon,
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
import { Chip, StatusPill } from "@/ui/aomi/status-pill";
import { Switch } from "@/ui/aomi/switch";
import { ActionRow } from "@/ui/aomi/action-row";
import type { WalletFamily } from "@/wallet/types";
import { BrandMark } from "@/account/account-management/controls";
import { AGENT_WALLET } from "@/account/account-management/wallet-model";
import { ConnectionAskModes } from "@/account/connections/connection-ask-modes";
import { PoliciesRow } from "@/account/policies/policies-row";
import { explorerUrl } from "@/thread/explorer-links";
import { AddressQr } from "./address-qr";
import { FamilyLabel } from "./family-label";
import { EVM_NETWORKS, familyName } from "./agent-wallet-model";
import { useRenameWallet, type AgentWalletActions } from "./agent-wallet-row";
import { ago } from "@/lib/format";
import { CopyButton } from "@/ui/aomi/copy-button";

/**
 * Account › agent wallet › Manage: Receive and Send, every connection with its
 * ask mode, then Policies, Rename and Pause, and Archive alone at the bottom.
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
        mark={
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
              : `used ${ago(wallet.last_used_at)}`,
        ]
          .filter(Boolean)
          .join(" · ")}
        onClose={onClose}
      />
      <div className={sheetBody}>
        <ListGroup>
          {addresses.length ? (
            <ActionRow
              icon={QrCodeIcon}
              label="Receive"
              description={<AddressLine addresses={addresses} />}
              step
              onClick={() => setReceive(addresses[0].family)}
            />
          ) : null}
          <ActionRow
            icon={ArrowUpRightIcon}
            label="Send"
            step
            onClick={onSend}
          />
        </ListGroup>

        <ConnectionAskModes
          agentWallet={archived ? undefined : wallet}
          brand="Aomi"
          disabled={paused}
          onClose={onClose}
          onPoliciesFiled={setFiled}
        />
        {archived ? null : (
          <ListGroup>
            <PoliciesRow walletId={wallet.id} filed={filed} onClose={onClose} />
            <ActionRow
              icon={PencilSimpleIcon}
              label="Rename"
              step
              onClick={() => renameWallet(wallet)}
            />
            <ListRow
              leading={
                <span className="flex size-8 shrink-0 items-center justify-center">
                  <PauseIcon className="size-4" />
                </span>
              }
              title={<span className="font-normal">Pause</span>}
              description={
                paused
                  ? pausedAll && !wallet.paused
                    ? "Every agent wallet is paused"
                    : "Nothing signs until you resume"
                  : undefined
              }
              trailing={
                <Switch
                  aria-label={`Pause ${wallet.name}`}
                  checked={wallet.paused}
                  disabled={pending}
                  onCheckedChange={onPause}
                />
              }
            />
          </ListGroup>
        )}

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

/** A wallet's addresses, short, on its Receive row. */
export const AddressLine = ({
  addresses,
}: {
  addresses: readonly { address: string }[];
}) => (
  <span className="type-address">
    {addresses.map(({ address }) => shortAddress(address)).join(" · ")}
  </span>
);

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
        onBack={onBack}
        title="Receive"
        description={`${wallet.name} · send only on the networks listed`}
        onClose={onClose}
      />
      <div className={sheetBody}>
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
                        <ArrowSquareOutIcon size={14} />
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
                  <Chip round key={name}>
                    {name}
                  </Chip>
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
