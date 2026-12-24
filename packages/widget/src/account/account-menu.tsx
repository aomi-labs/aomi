"use client";

import { cn } from "@/lib/cn";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccountStatusLine } from "./account-status-line";
import { LoadingLine } from "@/ui/aomi/loading-pane";
import {
  BookOpenIcon,
  CardholderIcon,
  GearSixIcon,
  LinkBreakIcon,
  PlusIcon,
  SignOutIcon,
  SunIcon,
  UserCircleIcon,
  ArrowSquareOutIcon,
} from "@/icons/ui-icons";
import { shortAddress } from "@aomi-labs/client";
import { AomiButton } from "@/ui/aomi/button";
import {
  MenuDivider,
  MenuRow,
  MenuRowBody,
  menuRowClass,
} from "@/ui/aomi/menu";
import { PendingMark, StatusPill } from "@/ui/aomi/status-pill";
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

/** A row in the grey card that adds something: quieter, on the card's inset. */
const quietRow = "text-aomi-muted hover:text-aomi-fg px-1.5";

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
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement;
    menu.current?.focus({ preventScroll: true });
    return () => {
      // Whatever a row opened keeps the focus it took.
      if (
        opener instanceof HTMLElement &&
        (!document.activeElement || document.activeElement === document.body)
      )
        opener.focus({ preventScroll: true });
    };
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
        ref={menu}
        tabIndex={-1}
        role="menu"
        aria-label="Account menu"
        className={cn(
          "aomi-menu-panel animate-in-pop z-popover absolute flex max-h-[calc(100dvh-1rem)] w-[min(264px,calc(100vw-1.5rem))] flex-col overflow-y-auto p-1.5 outline-none",
          placement === "above"
            ? "bottom-[calc(100%+8px)] left-0"
            : "top-[calc(100%+8px)] right-0 [--aui-pop-origin:top_right]",
        )}
      >
        <div className="bg-aomi-surface rounded-control mb-1.5 p-1">
          <div className="flex min-w-0 items-center gap-2.5 px-1.5 pt-2">
            <AccountAvatar seed={accountId} size={20} />
            <span className="type-row truncate">
              {accountLabel ?? walletLabel ?? "Account"}
            </span>
            {planLabel ? (
              <StatusPill className="bg-aomi-raised ml-auto">
                {planLabel}
              </StatusPill>
            ) : null}
          </div>
          {allowanceLine || allowanceLoading ? (
            <div className="text-aomi-muted type-meta mt-1.5 px-1.5">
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
            <p className="text-aomi-muted type-meta mt-1.5 px-1.5 leading-snug">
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
            <MenuRow
              label="Add a wallet"
              leading={<PlusIcon />}
              className={quietRow}
              onClick={onAddWallet}
            />
          ) : null}
        </div>

        {onSignIn ? (
          <AomiButton
            variant="primary"
            className="mb-1.5"
            onClick={() => {
              onClose();
              onSignIn();
            }}
          >
            Sign in
          </AomiButton>
        ) : null}

        {onManageAccount ? (
          <MenuRow
            label="Manage account"
            leading={<UserCircleIcon />}
            onClick={onManageAccount}
          />
        ) : null}
        {onToggleTheme ? (
          <MenuRow
            label="Theme"
            leading={<SunIcon />}
            trailing={
              <span className="text-aomi-muted">{themeLabel ?? "Auto"}</span>
            }
            onClick={onToggleTheme}
          />
        ) : null}
        {onOpenSettings ? (
          <MenuRow
            label={settingsLabel}
            leading={<GearSixIcon />}
            onClick={onOpenSettings}
          />
        ) : null}
        <a
          href="https://aomi.dev/docs"
          target="_blank"
          rel="noreferrer"
          className={menuRowClass}
          onClick={onClose}
        >
          <MenuRowBody
            label="Docs"
            leading={<BookOpenIcon />}
            trailing={<ArrowSquareOutIcon />}
          />
        </a>
        <MenuDivider />
        <MenuRow
          label="Session & wallet"
          leading={<CardholderIcon />}
          expanded={sessionOpen}
          onClick={() => setSessionOpen((value) => !value)}
        />
        {sessionOpen ? (
          <div className="bg-aomi-surface rounded-control mt-1 p-1">
            {address ? (
              <MenuRow
                label={`Disconnect ${walletLabel ?? "wallet"}`}
                detail="Stay signed in to Aomi"
                leading={<LinkBreakIcon />}
                onClick={onDisconnect}
              />
            ) : null}
            <MenuRow
              danger
              label="Sign out"
              leading={<SignOutIcon />}
              onClick={onSignOut}
            />
          </div>
        ) : null}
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
    <div className="bg-aomi-raised rounded-control my-1.5 overflow-hidden">
      {unlinked ? (
        <div className="border-aomi-border-soft flex items-center gap-2.5 border-b px-1.5 py-1.5">
          <MenuRowBody
            label={
              <span title={`New address in ${walletName(unlinked)}`}>
                New address
                <span className="sr-only"> in {walletName(unlinked)}</span>
              </span>
            }
            detail={shortAddress(unlinked.address)}
            leading={
              <BrandMark
                brand={walletName(unlinked)}
                dot="off"
                size={16}
                box={20}
              />
            }
          />
          {onVerify ? (
            <AomiButton
              size="sm"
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
              <MenuRow
                expanded
                className="px-1.5"
                label={`${slot.family === "evm" ? "EVM" : "SVM"} wallets`}
                onClick={() => setOpenFamily(null)}
              />
              <div
                ref={showActive}
                className="aui-command-list max-h-[164px] overflow-y-auto overscroll-contain"
              >
                {slot.rows.map((row) => (
                  <MenuRow
                    key={row.key}
                    {...walletLine(row)}
                    role="menuitemradio"
                    aria-checked={row.active}
                    aria-label={`Use ${rowTitle(row).title} ${shortAddress(row.address)}`}
                    disabled={Boolean(switching)}
                    trailing={
                      switching === row.key || row.activating ? (
                        <PendingMark />
                      ) : undefined
                    }
                    checked={row.active}
                    onClick={() => void activate(row)}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div key={slot.family}>
              <MenuRow
                {...walletLine(current)}
                trailing={<FamilyTag family={slot.family} />}
                expanded={false}
                aria-label={`${slot.family.toUpperCase()} default wallet: ${rowTitle(current).title}`}
                onClick={() => setOpenFamily(slot.family)}
              />
            </div>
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
    return <p className="type-meta text-aomi-muted px-1.5 py-2">No {label}</p>;
  return (
    <div>
      <MenuRow
        label={`Add ${label}`}
        leading={<PlusIcon />}
        className={quietRow}
        onClick={onAddWallet}
      />
    </div>
  );
}

const walletLine = (row: WalletRow) => ({
  label: rowTitle(row).title,
  detail: [shortAddress(row.address), rowEmail(row)]
    .filter(Boolean)
    .join(" · "),
  leading: (
    <BrandMark
      brand={walletName(row)}
      dot={row.connected ? "on" : "off"}
      size={16}
      box={20}
    />
  ),
  className: cn("px-1.5", !row.active && !row.connected && "opacity-60"),
});
