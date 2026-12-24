import {
  type LinkedAuthAccount,
  type AomiUserRef,
} from "@/wallet/account/types";
import { type WalletRow } from "@/wallet/composer/wallet-state";
import { type AomiSessionIdentity } from "@/wallet/types";
import { plural } from "@/lib/format";

export function walletConnectionSummary(wallets: readonly WalletRow[]): string {
  const linked = wallets.filter((wallet) => wallet.linked);
  const linkedOffline = linked.filter((wallet) => !wallet.connected).length;

  if (linked.length > 0) {
    const linkedLabel = plural(linked.length, "linked wallet");
    if (linkedOffline > 0) {
      return `${linkedLabel} · ${linkedOffline} not connected on this device`;
    }
    return `${linkedLabel} · all connected on this device`;
  }

  const connected = wallets.filter((wallet) => wallet.connected).length;
  if (connected > 0) {
    return `${plural(connected, "wallet")} connected on this device`;
  }
  return "No wallets linked yet";
}

export function visibleSignInMethods(
  accounts: readonly LinkedAuthAccount[],
): LinkedAuthAccount[] {
  return accounts.filter(
    (account) =>
      account.provider !== "better_auth" &&
      account.provider !== "email" &&
      account.provider !== "wallet" &&
      account.provider !== "siwe" &&
      account.provider !== "siws",
  );
}

/** A session label can help display this account, but never changes its identity. */
export function providerEmailDisplayHint(
  identity: AomiSessionIdentity,
  accounts: readonly LinkedAuthAccount[],
): string | undefined {
  const provider = identity.sessionProvider;
  const subject = identity.walletProviderSubject;
  const label = identity.primaryLabel?.trim();
  if (
    identity.status !== "connected" ||
    provider !== "privy" ||
    !subject ||
    !label ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(label)
  ) {
    return undefined;
  }
  return accounts.some(
    (account) => account.provider === provider && account.subject === subject,
  )
    ? label
    : undefined;
}

/** Prefer a chosen account name, then account email, then a verified session display hint. */
export function accountDisplayName(
  user: AomiUserRef | undefined,
  displayEmailHint?: string,
): string {
  const generatedProviderName = /^privy user$/i.test(
    user?.displayName?.trim() ?? "",
  );
  const email =
    user?.email &&
    !/^0x[a-f0-9]{40}@aomi\.dev$/i.test(user.email) &&
    !/@auth\.aomi\.local$/i.test(user.email)
      ? user.email
      : undefined;
  return (
    (!generatedProviderName ? user?.displayName : undefined) ??
    email ??
    (generatedProviderName ? displayEmailHint : undefined) ??
    "Aomi account"
  );
}
