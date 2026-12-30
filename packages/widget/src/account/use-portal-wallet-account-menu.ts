"use client";

import { useMemo } from "react";
import { useAccountCredits } from "./use-account-credits";
import { useAomiWalletKit } from "@/wallet/context";
import type { WalletAccountMenuOptions } from "@/account/account-menu-types";
import { tierLabel, useAccountOverview } from "./account-overview";
import { billingFromPosition } from "./usage/credits/format";
import { requestSettingsOpen } from "./settings-events";
import { useSettings, type ColorMode } from "./use-settings";
import {
  accountDisplayName,
  providerEmailDisplayHint,
} from "@/wallet/account-presentation";
import { formatUsd } from "@/lib/format";

const THEMES: Record<ColorMode, { label: string; next: ColorMode }> = {
  light: { label: "Light", next: "dark" },
  dark: { label: "Dark", next: "auto" },
  auto: { label: "System", next: "light" },
};

/**
 * Shared Portal and widget account menu config for the sidebar wallet chip.
 * Reuses the shared `/api/account` overview — same source as General settings.
 */
export function usePortalWalletAccountMenu(
  onOpenSettings: () => void,
  onManageAccount: () => void = onOpenSettings,
  options: {
    settings?: boolean;
    theme?: boolean;
  } = {},
): WalletAccountMenuOptions | undefined {
  const account = useAccountOverview();
  const planLabel = account ? tierLabel(account.user.tier) : undefined;
  const position = useAccountCredits();
  const billing =
    position.isPending && position.fetchStatus !== "idle"
      ? undefined
      : billingFromPosition(position.data);
  // Hosts publish this menu into shell state. Keep its memo dependencies on
  // displayed values; the billing projection is a new object every render.
  const secondaryLine = billing ? formatUsd(billing.availableUsd) : undefined;
  const allowanceLeft =
    billing && billing.allowanceUsd > 0
      ? Math.round(billing.allowanceLeft * 100) / 100
      : undefined;
  const secondaryLoading = billing === undefined;
  const { settings, updateSetting } = useSettings();
  const { colorMode } = settings;
  const adapter = useAomiWalletKit();
  const { accounts, accountGuest, accountUser, accountError, identity } =
    adapter;
  const activeAccount = accounts.find((account) => account.active);
  const displayEmailHint = accountUser
    ? providerEmailDisplayHint(identity, adapter.accountLinkedAccounts ?? [])
    : undefined;

  return useMemo(() => {
    // A Better Auth guest is only transport for guest chat. Do not present it
    // as an account or offer account-management actions; linking a wallet
    // replaces this temporary session with a verified wallet sign-in.
    if (!accountUser || accountGuest) return undefined;

    return {
      enabled: true,
      primaryLine: accountDisplayName(accountUser, displayEmailHint),
      secondaryLine,
      planLabel,
      allowanceLeft,
      secondaryLoading,
      noticeLine: accountError,
      walletLabel: activeAccount?.walletName,
      themeLabel: THEMES[colorMode].label,
      onToggleTheme:
        options.theme === false
          ? undefined
          : () => updateSetting("colorMode", THEMES[colorMode].next),
      onManageAccount,
      onOpenSettings: options.settings === false ? undefined : onOpenSettings,
      onOpenBilling:
        options.settings === false
          ? undefined
          : () => requestSettingsOpen("usage"),
      // DualWalletBar owns the unified sign-out and wallet disconnect action.
    };
  }, [
    accountError,
    accountGuest,
    accountUser,
    displayEmailHint,
    activeAccount?.walletName,
    onManageAccount,
    onOpenSettings,
    secondaryLine,
    planLabel,
    allowanceLeft,
    secondaryLoading,
    colorMode,
    updateSetting,
    options.settings,
    options.theme,
  ]);
}
