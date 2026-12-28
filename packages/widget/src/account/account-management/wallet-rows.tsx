import { cn } from "@/lib/cn";
import { useEffect, useState, type ReactNode } from "react";
import {
  CaretRightIcon,
  CheckCircleIcon,
  EnvelopeIcon,
  PencilSimpleIcon,
  SignOutIcon,
  SlidersHorizontalIcon,
  TrashIcon,
} from "@/icons/ui-icons";
import { shortAddress, type AomiServiceLocation } from "@aomi-labs/client";
import { aomiButton } from "@/ui/aomi/button";
import { CopiedIcon } from "@/ui/aomi/copy-button";
import { useRenameDialog } from "@/ui/aomi/rename-dialog";
import { PendingMark, StatusPill } from "@/ui/aomi/status-pill";
import type { LinkedAuthAccount } from "@/wallet/account/types";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { ActionsMenu, BrandMark, copyText, type MenuItem } from "./controls";
import {
  walletName,
  familyTag,
  pendingHint,
  providerName,
  rowEmail,
  rowTitle,
  type LoginGroup,
} from "./wallet-model";

/** What a wallet's row can do. A wallet is its addresses, one per family. */
type WalletHandler = (rows: WalletRow[]) => void;

/** A sign-in wallet's Manage sheet: its name, wallet brand and addresses. */
export type ManagedWallet = { name: string; brand: string; rows: WalletRow[] };

export type WalletRowHandlers = {
  pending: string | null;
  onManage?: (wallet: ManagedWallet) => void;
  onActivate?: WalletHandler;
  onVerify?: () => void;
  onRename?: (rows: WalletRow[], label: string | null) => Promise<boolean>;
  onDisconnect?: WalletHandler;
  onRemove?: WalletHandler;
};

/** One address: its family and the short form. Clicking it copies the rest. */
function Address({ row, tagged }: { row: WalletRow; tagged: boolean }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      data-wallet-row={row.key}
      data-active={row.active || undefined}
      aria-label={copied ? "Copied" : `Copy address ${row.address}`}
      title={row.address}
      onClick={() => void copyText(row.address).then(() => setCopied(true))}
      className={cn(
        "type-address hover:text-aomi-fg focus-visible:ring-aomi-ring group/address rounded-chip pointer-events-auto flex items-center gap-1.5 whitespace-nowrap transition-colors outline-none focus-visible:ring-2",
        // With two, the one Aomi uses is dark.
        row.active && tagged ? "text-aomi-fg" : "text-aomi-muted",
      )}
    >
      <span className="type-label font-sans">{familyTag(row.family)}</span>
      {shortAddress(row.address)}
      <span
        className={cn(
          "transition-opacity [&_svg]:size-3",
          !copied &&
            "opacity-0 group-hover/address:opacity-100 group-focus-visible/address:opacity-100",
        )}
      >
        <CopiedIcon copied={copied} />
      </span>
    </button>
  );
}

/**
 * One wallet: its mark and name over its addresses, side by side. The active
 * one is green and says so. Clicking another uses it, or does the step it
 * needs first, which the row says on hover.
 */
export function WalletLine({
  rows,
  name,
  brand,
  email,
  state,
  dim = false,
  items,
  busy = false,
  pending,
  onActivate,
  onVerify,
  onSelect,
  detail,
  title,
}: Pick<WalletRowHandlers, "pending" | "onActivate" | "onVerify"> & {
  rows: WalletRow[];
  name: string;
  brand: string | AomiServiceLocation;
  email?: string;
  /** Open the row, e.g. a service account's Manage sheet, instead of using it. */
  onSelect?: () => void;
  /** Shown in place of the addresses. */
  detail?: ReactNode;
  /** Shown in place of the name, which still labels its buttons. */
  title?: string;
  /** Before the buttons, e.g. Paused. */
  state?: ReactNode;
  /** Greys the mark, e.g. a paused wallet. */
  dim?: boolean;
  /** Its ⋯ menu. */
  items: MenuItem[];
  busy?: boolean;
}) {
  const active = rows.some((row) => row.active);
  const rest = rows.filter((row) => !row.active);
  const unlinked = rows.some((row) => !row.linked);
  const locked = pending !== null;
  const working =
    busy ||
    rows.some((row) => row.activating || pending?.endsWith(`:${row.key}`));
  const step = rest.map(pendingHint).find(Boolean);
  const click = onSelect
    ? onSelect
    : unlinked
      ? onVerify
      : !active && rest.length && onActivate
        ? () => onActivate(rest)
        : undefined;
  // A detail line replaces the addresses, so labels name the wallet only.
  const short =
    !detail && rows.length === 1 ? ` ${shortAddress(rows[0]!.address)}` : "";
  // Part of a wallet: the other family may already use another one.
  const uses: MenuItem[] =
    rows.length > 1 && onActivate
      ? rest.map((row) => ({
          label: `Use on ${familyTag(row.family)}`,
          icon: CheckCircleIcon,
          onSelect: () => onActivate([row]),
        }))
      : [];

  return (
    <div
      data-wallet={name}
      data-active={active || undefined}
      className={cn(
        "group relative flex min-h-14 items-center gap-3 pr-3 pl-4 transition-colors",
        active
          ? "bg-aomi-success-wash"
          : click &&
              "hover:bg-aomi-hover has-[[data-row-main]:focus-visible]:ring-aomi-ring has-[[data-row-main]:focus-visible]:ring-2 has-[[data-row-main]:focus-visible]:ring-inset",
      )}
    >
      {active ? (
        <span
          className="bg-aomi-success absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full"
          aria-hidden="true"
        />
      ) : null}
      {click ? (
        <button
          type="button"
          data-row-main
          aria-label={`${onSelect ? "Manage" : unlinked ? "Verify" : "Use"} ${name}${short}`}
          disabled={locked}
          onClick={click}
          className="absolute inset-0 outline-none disabled:cursor-default"
        />
      ) : null}
      <span className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-3 py-2.5">
        <BrandMark
          brand={brand}
          dim={dim}
          dot={
            dim || !rows.some((row) => row.connected || row.kind === "agent")
              ? "off"
              : "on"
          }
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="type-row truncate">{title ?? name}</span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-0.5">
            {detail ??
              rows.map((row) => (
                <Address key={row.key} row={row} tagged={rows.length > 1} />
              ))}
            {email ? (
              <span className="type-meta text-aomi-muted truncate">
                {email}
              </span>
            ) : null}
          </span>
        </span>
      </span>
      <div className="pointer-events-none relative flex shrink-0 items-center gap-1 [&_button]:pointer-events-auto">
        {state ? <span className="mr-1">{state}</span> : null}
        {working ? (
          <PendingMark className="mx-2" />
        ) : active ? (
          <StatusPill tone="success" className="mr-1">
            Active
          </StatusPill>
        ) : unlinked && onVerify ? (
          <button
            type="button"
            disabled={locked}
            onClick={onVerify}
            className={aomiButton({ variant: "secondary", size: "sm" })}
          >
            Verify
          </button>
        ) : click && !onSelect ? (
          <span
            data-hint
            className="type-meta text-aomi-muted hidden items-center gap-0.5 whitespace-nowrap opacity-0 transition-opacity group-hover:opacity-100 group-has-[[data-row-main]:focus-visible]:opacity-100 pointer-fine:inline-flex"
          >
            {step ?? "Use this wallet"}
            {step ? <CaretRightIcon className="size-3" /> : null}
          </span>
        ) : null}
        {items.length || uses.length ? (
          <ActionsMenu
            label={`Actions for ${name}${short}`}
            items={[...uses, ...items]}
            disabled={locked}
            busy={busy}
          />
        ) : null}
      </div>
    </div>
  );
}

/** A wallet app you sign with, e.g. MetaMask, or Phantom on both families. */
export function AppWalletRow({
  rows,
  pending,
  onManage,
  onRename,
  onDisconnect,
  onRemove,
  ...use
}: WalletRowHandlers & { rows: WalletRow[] }) {
  const { rename, dialog } = useRenameDialog();
  const [first] = rows as [WalletRow, ...WalletRow[]];
  const { title } = rowTitle(first);
  const brand = walletName(first);
  const linked = rows.every((row) => row.linkedWalletId);
  const here = rows.filter((row) =>
    row.actions.some((action) => action.kind === "disconnect"),
  );
  const items: MenuItem[] = [];
  if (onManage)
    items.push({
      label: "Manage",
      icon: SlidersHorizontalIcon,
      onSelect: () => onManage({ name: title, brand, rows }),
    });
  if (linked && onRename)
    items.push({
      label: "Rename",
      icon: PencilSimpleIcon,
      onSelect: () =>
        rename({
          title: "Rename wallet",
          description: `Only you see this name. Leave it empty to show "${brand}".`,
          value: first.label ?? "",
          placeholder: brand,
          allowEmpty: true,
          onSave: (label) => onRename(rows, label || null),
        }),
    });
  if (here.length && onDisconnect)
    items.push({
      label: "Sign out on this device",
      icon: SignOutIcon,
      onSelect: () => onDisconnect(here),
    });
  if (linked && onRemove)
    items.push({
      label: "Remove from account",
      icon: TrashIcon,
      danger: true,
      onSelect: () => onRemove(rows),
    });
  return (
    <>
      <WalletLine
        rows={rows}
        name={title}
        brand={brand}
        items={items}
        pending={pending}
        {...use}
      />
      {dialog}
    </>
  );
}

/** A Privy login with the addresses it holds. */
export function LoginRow({
  group,
  pending,
  onManage,
  onActivate,
  onSignOutProvider,
  onRemoveLogin,
}: WalletRowHandlers & {
  group: LoginGroup;
  onSignOutProvider?: (group: LoginGroup) => void;
  onRemoveLogin?: (identity: LinkedAuthAccount, group: LoginGroup) => void;
}) {
  const { rows, identity } = group;
  const name = providerName(group.provider);
  const email = identity?.email;
  const items: MenuItem[] = [];
  if (onManage)
    items.push({
      label: "Manage",
      icon: SlidersHorizontalIcon,
      onSelect: () => onManage({ name, brand: name, rows }),
    });
  if (email)
    items.push({
      label: "Copy email",
      icon: EnvelopeIcon,
      onSelect: () => copyText(email),
    });
  if (rows.some((row) => row.connected) && onSignOutProvider)
    items.push({
      label: "Sign out on this device",
      icon: SignOutIcon,
      onSelect: () => onSignOutProvider(group),
    });
  if (identity && onRemoveLogin)
    items.push({
      label: "Remove from account",
      icon: TrashIcon,
      danger: true,
      onSelect: () => onRemoveLogin(identity, group),
    });
  return (
    <div data-wallet-provider={group.provider}>
      <WalletLine
        rows={rows}
        name={name}
        brand={name}
        email={rows.map(rowEmail).find(Boolean) ?? email}
        items={items}
        busy={
          pending === `provider:${group.key}` ||
          pending === `remove-login:${group.key}`
        }
        pending={pending}
        onActivate={onActivate}
      />
    </div>
  );
}
