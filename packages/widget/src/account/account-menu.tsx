"use client";

import { cn } from "@/lib/cn";
import { useCallback, useEffect, useState } from "react";
import { AccountStatusLine } from "./account-status-line";
import { LoadingLine } from "@/ui/aomi/loading-pane";
import {
  CardholderIcon,
  CaretDownIcon,
  CaretUpIcon,
  CheckIcon,
  LinkBreakIcon,
  PlusIcon,
  SignOutIcon,
} from "@/icons/ui-icons";
import { shortAddress } from "@aomi-labs/client";
import { AomiButton } from "@/ui/aomi/button";
import { PendingMark, Tag } from "@/ui/aomi/status-pill";
import { AccountAvatar } from "./account-avatar";
import type { WalletFamily } from "@/wallet/types";
import { BrandMark } from "./account-management/controls";
import { FamilyTag } from "./account-management/family-tag";
import {
  walletName,
  familySlots,
  rowEmail,
  rowTitle,
} from "./account-management/wallet-model";
import type { WalletRow } from "@/wallet/composer/wallet-state";

type ActivateResult = "active" | "switching" | "connecting";

export type AccountMenuProps = {
  open: boolean;
  placement?: "above" | "below";
  accountLabel?: string;
  accountId?: string;
  address?: string;
  walletLabel?: string;
  allowanceLine?: string;
  planLabel?: string;
  /** Fraction of the monthly allowance left (0–1), drawn as a ring. */
  allowanceLeft?: number;
  allowanceLoading?: boolean;
  noticeLine?: string;
  themeLabel?: string;
  rows?: readonly WalletRow[];
  /** A connected address that is not in the account yet. */
  unlinked?: WalletRow;
  onClose: () => void;
  onManageAccount?: () => void;
  onToggleTheme?: () => void;
  onOpenSettings?: () => void;
  settingsLabel?: string;
  onSignIn?: () => void;
  onActivateWallet?: (key: string) => Promise<ActivateResult>;
  onAddWallet?: () => void;
  onVerify?: () => void;
  onSignOut: () => void;
  onDisconnect: () => void;
};

function MenuRow({
  label,
  trailing,
  onClick,
}: {
  label: string;
  trailing?: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-aomi-fg aomi-menu-row flex h-9 w-full items-center justify-between px-2.5 text-left type-control transition-colors"
    >
      <span>{label}</span>
      {trailing ? (
        <span className="text-aomi-muted type-meta">{trailing}</span>
      ) : null}
    </button>
  );
}

export function AccountMenu({
  open,
  placement = "above",
  accountLabel,
  accountId,
  address,
  walletLabel,
  allowanceLine,
  planLabel,
  allowanceLeft,
  allowanceLoading = false,
  noticeLine,
  themeLabel,
  rows = [],
  unlinked,
  onClose,
  onManageAccount,
  onToggleTheme,
  onOpenSettings,
  settingsLabel = "Settings",
  onSignIn,
  onActivateWallet,
  onAddWallet,
  onVerify,
  onSignOut,
  onDisconnect,
}: AccountMenuProps) {
  const [sessionOpen, setSessionOpen] = useState(false);

  useEffect(() => {
    if (!open) setSessionOpen(false);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <>
      <button
        type="button"
        aria-label="Dismiss account menu"
        className="z-popover fixed inset-0 cursor-default"
        onClick={onClose}
      />
      <div
        role="menu"
        aria-label="Account menu"
        className={cn(
          "aomi-menu-panel animate-in-pop z-popover absolute flex max-h-[calc(100dvh-1rem)] w-[min(248px,calc(100vw-1.5rem))] flex-col overflow-y-auto p-2",
          placement === "above"
            ? "bottom-[calc(100%+8px)] left-0"
            : "right-0 top-[calc(100%+8px)]",
        )}
      >
        <div className="bg-aomi-surface mx-0.5 mb-2 rounded-control px-2 pb-1.5 pt-3">
          <div className="flex min-w-0 items-center gap-2 px-1">
            <AccountAvatar seed={accountId} size={20} />
            <span className="truncate type-meta font-semibold">
              {accountLabel ?? walletLabel ?? "Account"}
            </span>
            {planLabel ? <Tag className="ml-auto">{planLabel}</Tag> : null}
          </div>
          {allowanceLine || allowanceLoading ? (
            <div className="text-aomi-muted mt-1.5 px-1 type-meta font-medium">
              {allowanceLoading ? (
                <LoadingLine className="w-24" />
              ) : allowanceLine ? (
                <AccountStatusLine
                  creditsLine={`${allowanceLine} available`}
                  allowanceLeft={allowanceLeft}
                />
              ) : null}
            </div>
          ) : null}
          {noticeLine ? (
            <p className="text-aomi-muted mt-2 px-1 type-meta leading-snug">
              {noticeLine}
            </p>
          ) : null}
          <SignsWithRows
            rows={rows}
            unlinked={unlinked}
            onActivateWallet={onActivateWallet}
            onVerify={onVerify}
            onAddWallet={onAddWallet}
            onClose={onClose}
          />
          {onAddWallet ? (
            <button
              type="button"
              onClick={onAddWallet}
              className="text-aomi-muted hover:text-aomi-fg mt-1 flex w-full items-center gap-2 rounded-control px-1.5 py-1.5 type-control transition-colors"
            >
              <PlusIcon size={13} />
              Add a wallet
            </button>
          ) : null}
        </div>

        {onSignIn ? (
          <button
            type="button"
            onClick={() => {
              onClose();
              onSignIn();
            }}
            className="bg-aomi-fg text-aomi-bg mx-0.5 mb-1 flex h-9 w-[calc(100%-4px)] items-center justify-center rounded-control px-2.5 type-meta font-medium transition-opacity hover:opacity-90"
          >
            Sign in
          </button>
        ) : null}

        {onManageAccount ? (
          <MenuRow
            label="Manage account"
            trailing="›"
            onClick={onManageAccount}
          />
        ) : null}
        {onToggleTheme ? (
          <MenuRow
            label="Theme"
            trailing={`${themeLabel ?? "Auto"} ›`}
            onClick={onToggleTheme}
          />
        ) : null}
        {onOpenSettings ? (
          <MenuRow label={settingsLabel} onClick={onOpenSettings} />
        ) : null}
        <a
          href="https://aomi.dev/docs"
          target="_blank"
          rel="noreferrer"
          className="text-aomi-muted aomi-menu-row hover:text-aomi-fg flex h-9 items-center px-2.5 type-meta transition-colors"
          onClick={onClose}
        >
          Docs
        </a>
        <div className="border-aomi-border-soft mx-0.5 mt-2 border-t pt-2">
          <button
            type="button"
            aria-expanded={sessionOpen}
            onClick={() => setSessionOpen((value) => !value)}
            className="text-aomi-fg aomi-menu-row flex h-9 w-full items-center gap-2 px-2.5 type-control font-medium transition-colors"
          >
            <CardholderIcon className="text-aomi-muted" size={14} />
            <span className="flex-1 text-left">Session &amp; wallet</span>
            <CaretDownIcon
              className={`text-aomi-muted transition-transform ${sessionOpen ? "rotate-180" : ""}`}
              size={14}
            />
          </button>

          {sessionOpen ? (
            <div className="bg-aomi-surface border-aomi-border-soft mt-1 overflow-hidden rounded-control border p-1">
              {address ? (
                <button
                  type="button"
                  onClick={onDisconnect}
                  className="aomi-menu-row flex w-full items-center gap-2.5 px-2.5 py-2 text-left transition-colors"
                >
                  <LinkBreakIcon className="text-aomi-muted shrink-0" size={14} />
                  <span className="min-w-0 flex-1">
                    <span className="text-aomi-fg block type-meta font-medium">
                      Disconnect {walletLabel ?? "wallet"}
                    </span>
                    <span className="text-aomi-muted block type-label leading-snug">
                      Keep the Aomi account signed in
                    </span>
                  </span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={onSignOut}
                className="hover:bg-aomi-danger-tint flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left transition-colors"
              >
                <SignOutIcon className="text-aomi-danger shrink-0" size={14} />
                <span className="min-w-0 flex-1">
                  <span className="text-aomi-danger block type-meta font-medium">
                    Sign out
                  </span>
                  <span className="text-aomi-muted block type-label leading-snug">
                    End the session and disconnect this device
                  </span>
                </span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}

/**
 * One row per family the account has: the address that signs right now. A
 * row expands in place into that family's addresses; a usable one switches
 * at once and the menu stays open, others open their step.
 */
function SignsWithRows({
  rows,
  unlinked,
  onActivateWallet,
  onVerify,
  onAddWallet,
  onClose,
}: {
  rows: readonly WalletRow[];
  unlinked?: WalletRow;
  onActivateWallet?: (key: string) => Promise<ActivateResult>;
  onVerify?: () => void;
  onAddWallet?: () => void;
  onClose: () => void;
}) {
  const [openFamily, setOpenFamily] = useState<WalletFamily | null>(null);
  const [switching, setSwitching] = useState<string>();
  const slots = familySlots(rows);
  const showActive = useCallback((el: HTMLElement | null) => {
    el?.querySelector('[aria-checked="true"]')?.scrollIntoView?.({
      block: "nearest",
    });
  }, []);
  if (!rows.length && !unlinked && !onAddWallet) return null;

  const activate = async (row: WalletRow) => {
    if (row.active || !onActivateWallet || switching) return;
    setSwitching(row.key);
    try {
      const result = await onActivateWallet(row.key);
      if (result !== "active") onClose();
    } catch (error) {
      console.warn("[AccountMenu] wallet switch failed", error);
    } finally {
      setSwitching(undefined);
    }
  };

  return (
    <div className="bg-aomi-raised mt-2.5 overflow-hidden rounded-control border border-transparent">
      {unlinked ? (
        <div className="border-aomi-border-soft flex items-center gap-2 border-b px-2 py-1.5">
          <BrandMark
            brand={walletName(unlinked)}
            dot="off"
            size={15}
            box={26}
          />
          <span className="min-w-0 flex-1">
            <span
              className="text-aomi-fg type-meta block font-medium"
              title={`New address in ${walletName(unlinked)}`}
            >
              New address
              <span className="sr-only"> in {walletName(unlinked)}</span>
            </span>
            <span className="text-aomi-muted type-address block truncate">
              {shortAddress(unlinked.address)}
            </span>
          </span>
          {onVerify ? (
            <AomiButton
              size="sm"
              className="type-meta h-6 px-2.5"
              onClick={() => {
                onClose();
                onVerify();
              }}
            >
              Verify
            </AomiButton>
          ) : null}
        </div>
      ) : null}
      <div className="divide-aomi-border-soft divide-y">
        {slots.map((slot) => {
          const expanded = openFamily === slot.family;
          const current = slot.current;
          if (!current)
            return (
              <EmptyFamilyRow
                key={slot.family}
                family={slot.family}
                onAddWallet={onAddWallet}
              />
            );
          return expanded ? (
            <div
              key={slot.family}
              role="group"
              aria-label={`${slot.family.toUpperCase()} wallets`}
            >
              <button
                type="button"
                aria-expanded
                onClick={() => setOpenFamily(null)}
                className="aomi-nav-row flex w-full items-center justify-between px-2.5 py-2 text-left type-control font-medium transition-colors"
              >
                {slot.family === "evm" ? "EVM" : "SVM"} wallets
                <CaretUpIcon className="text-aomi-muted" size={14} />
              </button>
              <div
                ref={showActive}
                className="max-h-[140px] overflow-y-auto overscroll-contain"
              >
                {slot.rows.map((row) => (
                  <button
                    key={row.key}
                    type="button"
                    role="menuitemradio"
                    aria-checked={row.active}
                    aria-label={`Use ${rowTitle(row).title} ${shortAddress(row.address)}`}
                    disabled={Boolean(switching)}
                    onClick={() => void activate(row)}
                    className="aomi-menu-row flex w-full items-center gap-2 px-2 py-1.5 text-left transition-colors"
                  >
                    <WalletLine row={row} />
                    {switching === row.key || row.activating ? (
                      <PendingMark />
                    ) : row.active ? (
                      <CheckIcon className="text-aomi-fg" size={14} />
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <button
              key={slot.family}
              type="button"
              aria-expanded={false}
              aria-label={`${slot.family.toUpperCase()} default wallet: ${rowTitle(current).title}`}
              onClick={() => setOpenFamily(slot.family)}
              className="aomi-nav-row flex w-full items-center gap-2 px-2 py-1.5 text-left transition-colors"
            >
              <WalletLine row={current} />
              <FamilyTag family={slot.family} />
              <CaretDownIcon className="text-aomi-muted" size={14} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** A family with no address: one row that adds one. */
function EmptyFamilyRow({
  family,
  onAddWallet,
}: {
  family: WalletFamily;
  onAddWallet?: () => void;
}) {
  const label = `${family.toUpperCase()} wallet`;
  if (!onAddWallet)
    return (
      <div className="text-aomi-muted flex w-full items-center px-2 py-2 pl-3 text-left type-meta">
        No {label}
      </div>
    );
  return (
    <button
      type="button"
      onClick={onAddWallet}
      className="text-aomi-muted aomi-nav-row hover:text-aomi-fg flex w-full items-center gap-2 px-2 py-1.5 text-left type-control transition-colors"
    >
      <span className="flex size-[26px] shrink-0 items-center justify-center">
        <PlusIcon size={14} />
      </span>
      Add {label}
    </button>
  );
}

function WalletLine({ row }: { row: WalletRow }) {
  return (
    <span
      className={cn(
        "flex min-w-0 flex-1 items-center gap-2",
        !row.active && !row.connected && "opacity-60",
      )}
    >
      <BrandMark
        brand={walletName(row)}
        dot={row.connected ? "on" : "off"}
        size={15}
        box={26}
      />
      <span className="min-w-0 flex-1">
        <span className="text-aomi-fg block truncate type-meta font-medium">
          {rowTitle(row).title}
        </span>
        <span className="text-aomi-muted block truncate type-address">
          {shortAddress(row.address)}
          {rowEmail(row) ? (
            <span className="font-sans"> · {rowEmail(row)}</span>
          ) : null}
        </span>
      </span>
    </span>
  );
}
