"use client";

import { SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { lazy, Suspense, useEffect, useState } from "react";
import {
  ArchiveIcon,
  ArrowUpRightIcon,
  BoxArrowUpIcon,
  CheckIcon,
  CopyIcon,
  LinkBreakIcon,
  PauseIcon,
  PencilSimpleIcon,
  QrCodeIcon,
  ArrowSquareOutIcon,
} from "@/icons/ui-icons";
import {
  serviceName,
  shortAddress,
  type AomiAgentWallet,
  type AomiAgentWalletDelegation,
  type AomiWalletPolicies,
} from "@aomi-labs/client";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import { AomiButton, aomiButton } from "@/ui/aomi/button";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { TapTooltip } from "@/ui/aomi/section-header";
import { Segmented } from "@/ui/aomi/segmented";
import { StatusPill } from "@/ui/aomi/status-pill";
import { Switch } from "@/ui/aomi/switch";
import { ActionRow } from "@/ui/aomi/action-row";
import { useConfirmDialog } from "@/ui/aomi/confirm-dialog";
import { Notice } from "@/ui/aomi/notice";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import type { WalletFamily } from "@/wallet/types";
import { BrandMark } from "@/account/account-management/controls";
import { SolanaIcon } from "@/icons/chain-icons";
import { getChainIcon } from "@/icons/chain-map";
import {
  AGENT_WALLET,
  rowTitle,
  sameAccount,
  walletName,
} from "@/account/account-management/wallet-model";
import { Mono } from "@/account/account-management/labels";
import { ConnectionAskModes } from "@/account/connections/connection-ask-modes";
import { PoliciesRow } from "@/account/policies/policies-row";
import { explorerUrl } from "@/thread/explorer-links";
import { AddressQr } from "./address-qr";
import {
  EVM_NETWORKS,
  familyName,
  walletCapabilities,
} from "./agent-wallet-model";
import { useRenameWallet, type AgentWalletActions } from "./agent-wallet-row";
import { ago } from "@/lib/format";
import { CopyButton } from "@/ui/aomi/copy-button";

// Few wallets have a vault, so the sheet opens without its code.
const SwigVaultRows = lazy(() =>
  import("@/account/policies/swig-vault-rows").then((module) => ({
    default: module.SwigVaultRows,
  })),
);

/**
 * Account › agent wallet › Manage: Receive and Send, every connection with its
 * ask mode, then Policies, Rename and Pause, and Archive alone at the bottom.
 * Changes save at once; an ask mode that needs the admin wallet's signature is
 * filed as a policy change, reviewed in Settings › Policies. An exchange's
 * trading key holds no funds: its owner, who can use it, Pause and Disconnect.
 */
export function AgentWalletManage({
  wallet,
  rows,
  error,
  pausedAll,
  pending,
  onClose,
  onSend,
  onRename,
  onPause,
  onArchive,
  onDisconnect,
}: {
  wallet: AomiAgentWallet;
  rows: readonly WalletRow[];
  error: string | null;
  pausedAll: boolean;
  /** A wallet write is in flight. */
  pending: boolean;
  onClose: () => void;
  onSend: () => void;
  onRename: AgentWalletActions["onRename"];
  onPause: (paused: boolean) => void;
  onArchive: (archive: boolean) => void;
  onDisconnect: () => void;
}) {
  const { renameWallet, dialog: renameDialog } = useRenameWallet(onRename);
  const [receive, setReceive] = useState<WalletFamily | null>(null);
  // An ask mode made Instant on a wallet-admin wallet files a rule change instead.
  const [filed, setFiled] = useState<AomiWalletPolicies | null>(null);
  const { confirm, dialog } = useConfirmDialog();
  const { delegation } = wallet;
  const can = walletCapabilities(wallet);
  const archived = wallet.archived_at !== null;
  const disconnect = async () => {
    if (!delegation || !can.disconnect || pending) return;
    if (
      await confirm({
        title: `Disconnect ${delegation.name}?`,
        description: `Aomi stops signing. The key keeps its access until you revoke it on ${delegation.name}. Your positions and orders stay as they are.`,
        children: <ManageAccess delegation={delegation} />,
        confirmLabel: "Disconnect",
        tone: "danger",
      })
    )
      onDisconnect();
  };
  const paused = wallet.paused || pausedAll;
  // Deposits go where the funds live: under on-chain limits that is the
  // policy's operating address, not the key.
  const addresses = can.funds
    ? wallet.addresses.map((entry) => ({
        ...entry,
        address: entry.operating_address ?? entry.address,
      }))
    : [];

  if (receive && can.funds)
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
            brand={delegation ?? AGENT_WALLET}
            size={20}
            dim={paused || Boolean(can.attention)}
          />
        }
        title={delegation ? serviceName(delegation) : wallet.name}
        description={[
          delegation ? "Trading key" : "Agent wallet",
          can.attention,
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
        {error && <Notice>{error}</Notice>}
        {delegation && <DelegationOwner delegation={delegation} rows={rows} />}
        {can.funds && (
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
        )}

        {!archived && wallet.vaults?.length ? (
          <Suspense fallback={null}>
            <ListGroup>
              <SwigVaultRows wallet={wallet} />
            </ListGroup>
          </Suspense>
        ) : null}

        {can.permissions && (
          <ConnectionAskModes
            agentWallet={archived ? undefined : wallet}
            disabled={paused || pending}
            onClose={onClose}
            onPoliciesFiled={setFiled}
          />
        )}
        {(can.pause || can.disconnect) && (
          <ListGroup>
            {can.policies && (
              <PoliciesRow
                walletId={wallet.id}
                filed={filed}
                onClose={onClose}
              />
            )}
            {can.rename && (
              <ActionRow
                icon={PencilSimpleIcon}
                label="Rename"
                step
                onClick={() => renameWallet(wallet)}
              />
            )}
            {can.pause && (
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
                      : "Paused. Nothing signs."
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
            )}
          </ListGroup>
        )}

        {can.disconnect && (
          <ListGroup>
            <ActionRow
              icon={LinkBreakIcon}
              label="Disconnect"
              disabled={pending}
              danger
              onClick={() => void disconnect()}
            />
          </ListGroup>
        )}
        {can.archive && (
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
        )}
      </div>
      {dialog}
      {renameDialog}
    </SheetStack>
  );
}

/** The wallet whose funds the key trades, and what is left to do about it. */
function DelegationOwner({
  delegation,
  rows,
}: {
  delegation: AomiAgentWalletDelegation;
  rows: readonly WalletRow[];
}) {
  const { name, owner, expires_at_ms, status } = delegation;
  const row = rows.find((entry) => sameAccount(entry.address, owner));
  const brand = row ? walletName(row) : "Wallet";
  const expired = expires_at_ms <= Date.now();
  const help =
    status === "disabled"
      ? `Aomi no longer signs. Revoke the key on ${name} to remove its access.`
      : status === "pending" || status === "restricted"
        ? `Ask Aomi to finish connecting ${name}, or revoke the key there.`
        : undefined;
  return (
    <>
      <ListGroup>
        <ListRow
          leading={<BrandMark brand={brand} size={20} />}
          title={`Trades for ${row ? rowTitle(row).title : "your wallet"}`}
          description={
            <>
              <Mono>{shortAddress(owner)}</Mono>
              {` · ${expired ? "expired" : "until"} ${new Date(
                expires_at_ms,
              ).toLocaleDateString(undefined, { dateStyle: "medium" })}`}
            </>
          }
          trailing={<CopyButton value={owner} label="Copy owner address" />}
        />
      </ListGroup>
      {help && (
        <Notice
          tone="warning"
          action={<ManageAccess delegation={delegation} />}
        >
          {help}
        </Notice>
      )}
      {!help && expired && <ManageAccess delegation={delegation} />}
    </>
  );
}

function ManageAccess({
  delegation: { name, recovery_url, status },
}: {
  delegation: AomiAgentWalletDelegation;
}) {
  if (!recovery_url || status === "revoked") return null;
  return (
    <a
      className="type-meta text-aomi-accent-strong inline-flex w-fit shrink-0 items-center gap-1 font-medium hover:underline"
      href={recovery_url}
      target="_blank"
      rel="noopener noreferrer"
    >
      Open {name}
      <ArrowSquareOutIcon aria-hidden className="size-3.5" />
    </a>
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
        description={`To ${wallet.name}`}
        onClose={onClose}
      />
      <div className={sheetBody}>
        {wallet.addresses.length > 1 ? (
          <Segmented
            label="Address family"
            fullWidth
            value={family}
            onChange={onFamily}
            options={wallet.addresses.map((entry) => ({
              value: entry.family,
              label: familyName(entry.family),
            }))}
          />
        ) : null}
        {address ? (
          <>
            <ListGroup>
              <div className="flex flex-col items-center gap-3 px-4 py-5">
                <AddressQr address={address.address} />
                {/* Whole: it is what you check before you send. */}
                <p className="type-address text-aomi-fg text-center break-all">
                  {address.address}
                </p>
              </div>
              <div className="flex flex-col items-center gap-2.5 px-4 py-3.5">
                <p className="type-meta text-aomi-muted">
                  Only send on{" "}
                  {family === "evm"
                    ? `these ${EVM_NETWORKS.length} networks`
                    : "Solana"}
                </p>
                <Networks family={family} />
              </div>
            </ListGroup>
            <div className="flex gap-2">
              <CopyAddress address={address.address} />
              {explorer ? (
                <a
                  href={explorer}
                  target="_blank"
                  rel="noreferrer"
                  className={aomiButton({ size: "lg" })}
                >
                  Explorer
                  <ArrowSquareOutIcon />
                </a>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </>
  );
}

/** One row of logos on either family, so the sheet keeps its height. */
function Networks({ family }: { family: WalletFamily }) {
  const networks =
    family === "evm"
      ? EVM_NETWORKS.map(({ id, name }) => ({ name, Icon: getChainIcon(id) }))
      : [{ name: "Solana", Icon: SolanaIcon }];
  return (
    <div className="flex flex-wrap justify-center gap-1">
      {networks.map(({ name, Icon }) => (
        <TapTooltip key={name} text={name}>
          <button
            type="button"
            aria-label={name}
            className="bg-aomi-surface-2 text-aomi-fg focus-visible:ring-aomi-ring flex size-[22px] items-center justify-center rounded-full outline-none focus-visible:ring-2"
          >
            {Icon ? <Icon aria-hidden className="size-3.5" /> : name[0]}
          </button>
        </TapTooltip>
      ))}
    </div>
  );
}

/** The sheet's one main action. */
function CopyAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <AomiButton
      variant="primary"
      size="lg"
      className="flex-1"
      onClick={() =>
        void navigator.clipboard.writeText(address).then(
          () => setCopied(true),
          () => undefined,
        )
      }
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
      {copied ? "Copied" : "Copy address"}
    </AomiButton>
  );
}
