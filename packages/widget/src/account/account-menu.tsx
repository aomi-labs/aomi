"use client";

import { useState } from "react";
import {
  ArrowSquareOutIcon,
  BookOpenIcon,
  CreditCardIcon,
  GearSixIcon,
  LinkBreakIcon,
  PlusIcon,
  SignOutIcon,
  SunIcon,
  UserCircleIcon,
} from "@/icons/ui-icons";
import { shortAddress } from "@aomi-labs/client";
import { AllowanceRing } from "@/ui/aomi/allowance-ring";
import { AomiButton } from "@/ui/aomi/button";
import { Fold } from "@/ui/aomi/fold";
import { LoadingLine } from "@/ui/aomi/loading-pane";
import {
  MenuDivider,
  MenuRow,
  MenuRowBody,
  menuRowClass,
  moveMenuFocus,
} from "@/ui/aomi/menu";
import { RollingNumber } from "@/ui/aomi/rolling-number";
import { PendingMark } from "@/ui/aomi/status-pill";
import { PopoverContent } from "@/ui/popover";
import { cn } from "@/lib/cn";
import type { WalletFamily } from "@/wallet/types";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { BrandMark } from "./account-management/controls";
import {
  familySlots,
  familyTag,
  rowEmail,
  rowTitle,
  walletName,
} from "./account-management/wallet-model";

type ActivateResult = "active" | "switching" | "connecting";

export type AccountMenuProps = {
  /** The connected wallet's address and app, while one is connected. */
  address?: string;
  walletLabel?: string;
  allowanceLine?: string;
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
  onOpenBilling?: () => void;
  onSignIn?: () => void;
  onActivateWallet?: (key: string) => Promise<ActivateResult>;
  onAddWallet: () => void;
  onVerify?: () => void;
  onSignOut: () => void;
  onDisconnect: () => void;
};

/** What the account card opens. The card itself names the account. */
export function AccountMenu({
  allowanceLine,
  allowanceLeft,
  allowanceLoading = false,
  noticeLine,
  themeLabel,
  onClose,
  onManageAccount,
  onToggleTheme,
  onOpenSettings,
  onOpenBilling,
  onSignIn,
  onAddWallet,
  onSignOut,
  ...wallets
}: AccountMenuProps) {
  // A row that leads somewhere else closes the menu first.
  const leave = (go: () => void) => () => {
    onClose();
    go();
  };
  return (
    <PopoverContent
      role="menu"
      aria-label="Account menu"
      side="top"
      align="start"
      sideOffset={8}
      collisionPadding={8}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        (event.target as HTMLElement).focus({ preventScroll: true });
      }}
      onKeyDown={moveMenuFocus}
      className="flex max-h-(--radix-popover-content-available-height) w-[min(264px,calc(100vw-1.5rem))] flex-col overflow-y-auto p-1.5"
    >
      <div className="bg-aomi-surface rounded-control mb-1.5 p-1">
        {noticeLine ? (
          <p className="text-aomi-muted type-meta px-1.5 pt-1 pb-2 leading-snug">
            {noticeLine}
          </p>
        ) : null}
        <SignsWithRows {...wallets} leave={leave} onClose={onClose} />
        <MenuRow
          label="Add a wallet"
          leading={<PlusIcon />}
          className="px-1.5"
          onClick={leave(onAddWallet)}
        />
      </div>

      {onSignIn ? (
        <AomiButton
          variant="primary"
          className="mb-1.5"
          onClick={leave(onSignIn)}
        >
          Sign in
        </AomiButton>
      ) : null}

      {onOpenBilling && (allowanceLine || allowanceLoading) ? (
        <MenuRow
          label="Billing"
          leading={
            allowanceLeft === undefined ? (
              <CreditCardIcon />
            ) : (
              <AllowanceRing left={allowanceLeft} size={16} />
            )
          }
          trailing={
            allowanceLoading ? (
              <LoadingLine />
            ) : (
              <span className="text-aomi-muted">
                <RollingNumber value={allowanceLine ?? ""} /> left
              </span>
            )
          }
          onClick={leave(onOpenBilling)}
        />
      ) : null}
      {onOpenSettings ? (
        <MenuRow
          label="Settings"
          leading={<GearSixIcon />}
          onClick={leave(onOpenSettings)}
        />
      ) : onManageAccount ? (
        <MenuRow
          label="Manage account"
          leading={<UserCircleIcon />}
          onClick={leave(onManageAccount)}
        />
      ) : null}
      {onToggleTheme ? (
        // Stays open, so you can step through the choices.
        <MenuRow
          label="Theme"
          leading={<SunIcon />}
          trailing={
            <span className="text-aomi-muted">{themeLabel ?? "System"}</span>
          }
          onClick={onToggleTheme}
        />
      ) : null}
      <a
        href="https://aomi.dev/docs"
        target="_blank"
        rel="noreferrer"
        data-choice=""
        className={menuRowClass}
        onClick={onClose}
      >
        <MenuRowBody
          label="Docs"
          leading={<BookOpenIcon />}
          trailing={<ArrowSquareOutIcon className="text-aomi-muted size-3.5" />}
        />
      </a>
      <MenuDivider />
      <MenuRow
        label="Sign out"
        leading={<SignOutIcon />}
        onClick={leave(onSignOut)}
      />
    </PopoverContent>
  );
}

/**
 * One row per family the account has: the address that signs right now. A
 * row opens in place into the family's other addresses; a usable one switches
 * at once and the menu stays open, others open their step.
 */
function SignsWithRows({
  address,
  walletLabel,
  rows = [],
  unlinked,
  onActivateWallet,
  onVerify,
  onDisconnect,
  onClose,
  leave,
}: Pick<
  AccountMenuProps,
  | "address"
  | "walletLabel"
  | "rows"
  | "unlinked"
  | "onActivateWallet"
  | "onVerify"
  | "onDisconnect"
  | "onClose"
> & { leave: (go: () => void) => () => void }) {
  const [openFamily, setOpenFamily] = useState<WalletFamily | null>(null);
  const [switching, setSwitching] = useState<string>();
  const slots = familySlots(rows).flatMap(({ current, ...slot }) =>
    current ? [{ ...slot, current }] : [],
  );
  if (!slots.length && !unlinked && !address) return null;

  const activate = async (row: WalletRow) => {
    if (!onActivateWallet || switching) return;
    setSwitching(row.key);
    try {
      if ((await onActivateWallet(row.key)) !== "active") onClose();
    } catch (error) {
      console.warn("[AccountMenu] wallet switch failed", error);
    } finally {
      setSwitching(undefined);
    }
  };
  // Sits with the wallet it disconnects.
  const connectedSlot = slots.find(
    ({ current }) =>
      address && current.address.toLowerCase() === address.toLowerCase(),
  );
  const disconnect = address ? (
    <MenuRow
      label={`Disconnect ${walletLabel ?? "wallet"}`}
      leading={<LinkBreakIcon />}
      className="px-1.5"
      onClick={leave(onDisconnect)}
    />
  ) : null;

  return (
    <div className="bg-aomi-raised rounded-control divide-aomi-border-soft mb-1 divide-y overflow-hidden">
      {unlinked ? (
        <div className="flex items-center gap-2.5 px-1.5 py-1.5">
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
            <AomiButton size="sm" onClick={leave(onVerify)}>
              Verify
            </AomiButton>
          ) : null}
        </div>
      ) : null}
      {slots.map(({ family, current, rows: [, ...others] }) => {
        const own = connectedSlot?.family === family ? disconnect : null;
        const opens = Boolean(others.length || own);
        const open = opens && openFamily === family;
        return (
          <div key={family}>
            <MenuRow
              {...walletLine(current)}
              trailing={
                slots.length > 1 ? (
                  <span className="text-aomi-muted type-meta">
                    {familyTag(family)}
                  </span>
                ) : undefined
              }
              expanded={opens ? open : undefined}
              disabled={!opens}
              className={cn(walletLine(current).className, "opacity-100!")}
              aria-label={`${familyTag(family)} default wallet: ${rowTitle(current).title}`}
              onClick={() => setOpenFamily(open ? null : family)}
            />
            <Fold open={open}>
              {others.length ? (
                <div
                  role="group"
                  aria-label={`Other ${familyTag(family)} wallets`}
                  // Three wallets, then it scrolls.
                  className="aui-command-list max-h-[146px] overflow-y-auto overscroll-contain"
                >
                  {others.map((row) => (
                    <MenuRow
                      key={row.key}
                      {...walletLine(row)}
                      aria-label={`Use ${rowTitle(row).title} ${shortAddress(row.address)}`}
                      disabled={Boolean(switching)}
                      trailing={
                        switching === row.key || row.activating ? (
                          <PendingMark />
                        ) : undefined
                      }
                      onClick={() => void activate(row)}
                    />
                  ))}
                </div>
              ) : null}
              {own}
            </Fold>
          </div>
        );
      })}
      {connectedSlot ? null : disconnect}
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
