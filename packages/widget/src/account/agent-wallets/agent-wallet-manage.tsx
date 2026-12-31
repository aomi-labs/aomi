"use client";

import { SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { getAddress, isAddress } from "viem";
import { useEffect, useState } from "react";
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
import { RulesRow } from "@/account/rules/rules-row";
import { ProtectionRow } from "@/account/protection/protection-line";
import { useProtectionFlow } from "@/account/protection/use-protection-flow";
import { useRuleCatalog } from "@/account/rules/rule-sheet";
import { useRules } from "@/account/rules/use-rules";
import { useShellAomi } from "@/account/transport";
import { explorerUrl } from "@/thread/explorer-links";
import { AddressQr } from "./address-qr";
import {
  AGENT_NETWORKS,
  familyName,
  walletCapabilities,
  type EvmNetwork,
} from "./agent-wallet-model";
import { useRenameWallet, type AgentWalletActions } from "./agent-wallet-row";
import { ago } from "@/lib/format";
import { CopyButton } from "@/ui/aomi/copy-button";

/**
 * Account › agent wallet › Manage: Receive and Send, every connection with its
 * ask mode, Rules, Rename and Pause, and Archive alone at the bottom.
 * Changes save at once. An exchange's trading key holds no funds: its owner,
 * who can use it, Pause and Disconnect.
 */
export function AgentWalletManage({
  wallet,
  rows,
  error,
  pausedAll,
  pending,
  stopped,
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
  /** Families nobody should pay in to for now. */
  stopped?: readonly WalletFamily[];
  onClose: () => void;
  onSend: () => void;
  onRename: AgentWalletActions["onRename"];
  onPause: (paused: boolean) => void;
  onArchive: (archive: boolean) => void;
  onDisconnect: () => void;
}) {
  const { renameWallet, dialog: renameDialog } = useRenameWallet(onRename);
  const [receive, setReceive] = useState<WalletFamily | null>(null);
  const { confirm, dialog } = useConfirmDialog();
  const { delegation } = wallet;
  const can = walletCapabilities(wallet);
  const archived = wallet.archived_at !== null;
  const { rules } = useRules(useShellAomi(), can.rules ? wallet.id : undefined);
  const protection = useProtectionFlow({
    walletId: can.rules ? wallet.id : undefined,
    rules: rules && rules !== "failed" ? rules : null,
    catalog: useRuleCatalog().data,
    readOnly: archived,
  });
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
  const places = can.funds ? receivePlaces(wallet, stopped) : [];

  if (receive && can.funds)
    return (
      <SheetStack depth={1} onClose={onClose}>
        <ReceiveStep
          wallet={{ name: wallet.name, places }}
          family={receive}
          onFamily={setReceive}
          onBack={() => setReceive(null)}
          onClose={onClose}
        />
      </SheetStack>
    );

  if (protection.sheet) return protection.sheet;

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
            <ActionRow
              icon={QrCodeIcon}
              label="Receive"
              description={<AddressLine addresses={wallet.addresses} />}
              step
              onClick={() => setReceive(places[0].family)}
            />
            <ActionRow
              icon={ArrowUpRightIcon}
              label="Send"
              step
              disabled={!wallet.addresses.length}
              onClick={onSend}
            />
          </ListGroup>
        )}

        {can.permissions && (
          <ConnectionAskModes
            agentWallet={wallet}
            disabled={paused || pending}
            onClose={onClose}
          />
        )}
        {can.rules && (
          <ListGroup>
            <RulesRow
              walletId={wallet.id}
              rules={rules === "failed" ? undefined : rules}
              onClose={onClose}
            />
            <ProtectionRow flow={protection} readOnly={archived} />
          </ListGroup>
        )}
        {(can.pause || can.disconnect) && (
          <ListGroup>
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
}) =>
  addresses.length ? (
    <span className="type-address">
      {addresses.map(({ address }) => shortAddress(address)).join(" · ")}
    </span>
  ) : null;

/** Where money can come in, by family. */
export type ReceivePlace = {
  family: WalletFamily;
  /** Absent while the wallet is still being made. */
  address?: string;
  /** Nobody should pay in here now. */
  stopped?: boolean;
};

export const receivePlaces = (
  wallet: AomiAgentWallet,
  stopped: readonly WalletFamily[] = [],
): ReceivePlace[] => [
  ...wallet.addresses.map(({ family, address, deposits_stopped }) => ({
    family,
    address,
    stopped: deposits_stopped || stopped.includes(family),
  })),
  ...(wallet.pending ?? []).map((family) => ({
    family,
    stopped: stopped.includes(family),
  })),
];

/** Receive: a tab per family (only with two), the QR, the address, its networks. */
export function ReceiveStep({
  wallet,
  family,
  networks = AGENT_NETWORKS,
  onFamily,
  onBack,
  onClose,
}: {
  wallet: {
    name: string;
    places: readonly ReceivePlace[];
  };
  family: WalletFamily;
  /** Where its EVM address works; an agent wallet's by default. */
  networks?: readonly EvmNetwork[];
  onFamily: (family: WalletFamily) => void;
  onBack?: () => void;
  onClose: () => void;
}) {
  const place = wallet.places.find((entry) => entry.family === family);
  const given = place?.stopped ? undefined : place?.address;
  // Its checksum casing, as everywhere else it is shown.
  const address =
    given && isAddress(given, { strict: false }) ? getAddress(given) : given;
  const explorer = address
    ? explorerUrl(family === "evm" ? 1 : "solana:mainnet", "address", address)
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
        {wallet.places.length > 1 ? (
          <Segmented
            label="Address family"
            fullWidth
            value={family}
            onChange={onFamily}
            options={wallet.places.map((entry) => ({
              value: entry.family,
              label: familyName(entry.family),
            }))}
          />
        ) : null}
        {address ? (
          <>
            <ListGroup>
              <div className="flex flex-col items-center gap-3 px-4 py-5">
                <AddressQr address={address} />
                {/* Whole: it is what you check before you send. */}
                <p className="type-address text-aomi-fg text-center break-all">
                  {address}
                </p>
              </div>
              <div className="flex flex-col items-center gap-2.5 px-4 py-3.5">
                <p className="type-meta text-aomi-muted">
                  Only send on{" "}
                  {family === "evm"
                    ? `these ${networks.length} networks`
                    : "Solana"}
                </p>
                <Networks family={family} evm={networks} />
              </div>
            </ListGroup>
            <div className="flex gap-2">
              <CopyAddress address={address} />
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
        ) : place?.stopped ? (
          <Notice tone="warning">
            {family === "evm" ? "EVM" : "Solana"} deposits are stopped for now.
          </Notice>
        ) : (
          <Notice tone="neutral">
            Its {family === "evm" ? "EVM" : "Solana"} address is being made.
            This takes a few seconds.
          </Notice>
        )}
      </div>
    </>
  );
}

/** One row of logos on either family, so the sheet keeps its height. */
function Networks({
  family,
  evm,
}: {
  family: WalletFamily;
  evm: readonly EvmNetwork[];
}) {
  const networks =
    family === "evm"
      ? evm.map(({ id, name }) => ({ name, Icon: getChainIcon(id) }))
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
