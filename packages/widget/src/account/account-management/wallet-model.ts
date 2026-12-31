import type { LinkedAuthAccount } from "@/wallet/account/types";
import type { WalletFamily } from "@/wallet/types";
import type { WalletRow } from "@/wallet/composer/wallet-state";

type LoginProvider = "privy";

export type LoginGroup = {
  key: string;
  provider: LoginProvider;
  identity?: LinkedAuthAccount;
  rows: WalletRow[];
};

export function loginProvider(value?: string): LoginProvider | undefined {
  return value?.toLowerCase() === "privy" ? "privy" : undefined;
}

export const providerName = (provider: LoginProvider) =>
  ({ privy: "Privy" })[provider];

export const familyTag = (family: WalletFamily) =>
  family === "evm" ? "EVM" : "SVM";

/** Wallet identity uses the address, independent of the selected app. */
export const sameAccount = (a: string, b: string) =>
  a.startsWith("0x") ? a.toLowerCase() === b.toLowerCase() : a === b;

/** What an agent wallet is called where a wallet app's name would go. */
export const AGENT_WALLET = "Agent wallet";

/** The wallet app, e.g. "Rabby" or "Privy"; "Agent wallet" for an agent wallet. */
export const walletName = (row: WalletRow) => {
  if (row.kind === "agent") return AGENT_WALLET;
  const provider = loginProvider(row.provider);
  return row.brand ?? (provider ? providerName(provider) : "Wallet");
};

/**
 * The row as chat and Portfolio name it: by the app saved with the wallet,
 * not the extension connected now. One address can sit in several apps, and
 * a reply must read the same on every device and match its trace. Signing
 * surfaces keep the live brand.
 */
export const savedBrand = (row: WalletRow): WalletRow =>
  row.kind === "external" && row.walletApp
    ? { ...row, brand: row.walletApp }
    : row;

/**
 * The row title: the user's own name for the address, else the wallet app
 * ("Rabby", "Privy"). The app's logo beside it already names the app.
 */
export function rowTitle(row: WalletRow): { title: string } {
  return { title: row.label || walletName(row) };
}

/** The login's email beside an embedded wallet's address. */
export const rowEmail = (row: WalletRow) =>
  row.kind !== "agent" && loginProvider(row.provider)
    ? row.loginEmail
    : undefined;

/** The step a wallet needs before it can sign, in full. */
export function pendingHint(row: WalletRow): string | null {
  if (row.pendingStep === "switch") return `Switch in ${walletName(row)}`;
  if (row.pendingStep === "connect")
    return loginProvider(row.provider)
      ? `Sign in with ${walletName(row)}`
      : `Connect ${walletName(row)}`;
  return null;
}

/** The same step as a row's button: the row already names the wallet. */
export function pendingVerb(row: WalletRow): string | null {
  if (row.pendingStep === "switch") return "Switch";
  if (row.pendingStep === "connect")
    return loginProvider(row.provider) ? "Sign in" : "Connect";
  return null;
}

/** One "signs with" slot per family; `current` is unset when it has no address. */
export function familySlots(rows: readonly WalletRow[]) {
  return (["evm", "svm"] as const).map((family) => {
    const list = rows.filter((row) => row.linked && row.family === family);
    // The one that signs now; else the chosen one, shown as waiting for its step.
    const current =
      list.find((row) => row.active) ??
      list.find((row) => row.chosen) ??
      list.find((row) => row.connected) ??
      list.at(0);
    const ordered = current
      ? [current, ...list.filter((row) => row !== current)]
      : [];
    return { family, rows: ordered, current };
  });
}

/**
 * Wallet apps (then an address waiting to be verified), then one
 * group per Privy login with its addresses. The account graph does
 * not say which login owns an embedded address, so a provider's addresses
 * sit under its first login.
 */
function walletSections(
  rows: readonly WalletRow[],
  unlinked: WalletRow | undefined,
  signInMethods: readonly LinkedAuthAccount[],
): { wallets: WalletRow[][]; logins: LoginGroup[] } {
  const byProvider = new Map<LoginProvider, WalletRow[]>();
  const wallets: WalletRow[] = [];
  for (const row of rows) {
    // Agent wallets have their own group above these.
    if (row.kind === "agent") continue;
    const provider = loginProvider(row.provider);
    if (!provider) {
      if (row.linked) wallets.push(row);
      continue;
    }
    if (row.linked)
      byProvider.set(provider, [...(byProvider.get(provider) ?? []), row]);
  }
  const familyFirst = (list: WalletRow[] = []) =>
    [...list].sort(
      (a, b) => Number(a.family === "svm") - Number(b.family === "svm"),
    );
  const logins: LoginGroup[] = [];
  for (const identity of signInMethods) {
    const provider = loginProvider(identity.provider);
    if (!provider) continue;
    logins.push({
      key: `identity:${identity.id}`,
      provider,
      identity,
      rows: familyFirst(byProvider.get(provider)),
    });
    byProvider.delete(provider);
  }
  for (const [provider, list] of byProvider) {
    logins.push({
      key: `provider:${provider}`,
      provider,
      rows: familyFirst(list),
    });
  }
  return {
    wallets: [
      ...walletGroups(wallets).map((group) => group.rows),
      ...(unlinked ? [[unlinked]] : []),
    ],
    logins,
  };
}

/** One wallet you sign with: a wallet app, or a Privy login. */
export type SignInWallet = {
  key: string;
  name: string;
  brand: string;
  /** The app behind a renamed wallet, or the login's email. */
  note?: string;
  rows: WalletRow[];
  login?: LoginGroup;
  /** Connected here, but not in the account yet. */
  unlinked?: boolean;
};

/** Every wallet you sign with, wallet apps first, as the account lists them. */
export function signInWallets(
  ...sources: Parameters<typeof walletSections>
): SignInWallet[] {
  const { wallets, logins } = walletSections(...sources);
  return [
    ...wallets.map((rows): SignInWallet => {
      const first = rows[0]!;
      const { title } = rowTitle(first);
      const brand = walletName(first);
      return {
        key: first.key,
        name: title,
        brand,
        note: title === brand ? undefined : brand,
        rows,
        unlinked: !first.linked,
      };
    }),
    ...logins.map((login): SignInWallet => {
      const name = providerName(login.provider);
      return {
        key: login.key,
        name,
        brand: name,
        note: login.rows.map(rowEmail).find(Boolean) ?? login.identity?.email,
        rows: login.rows,
        login,
      };
    }),
  ];
}

/** One wallet as the account list shows it: its addresses, EVM first. */
export type WalletGroup = { title: string; rows: WalletRow[] };

/**
 * Rows grouped by wallet, the way the account list groups them: a
 * Privy login's addresses together, an agent wallet's addresses (they share
 * its name) together, and a wallet app's addresses of one name together.
 * A wallet holds one address per family, so a second address of the same
 * family starts another group. Order follows the first row of each.
 */
export function walletGroups(rows: readonly WalletRow[]): WalletGroup[] {
  const groups: { key: string; rows: WalletRow[] }[] = [];
  for (const row of rows) {
    const provider =
      row.kind === "agent" ? undefined : loginProvider(row.provider);
    const key = provider
      ? `login:${provider}`
      : `${row.kind}:${row.kind === "agent" ? "" : walletName(row)}:${row.label ?? ""}`;
    const group = groups.find(
      (candidate) =>
        candidate.key === key &&
        !candidate.rows.some((own) => own.family === row.family),
    );
    if (group) group.rows.push(row);
    else groups.push({ key, rows: [row] });
  }
  return groups.map(({ key, rows: own }) => {
    const [first] = own.sort(
      (a, b) => Number(a.family === "svm") - Number(b.family === "svm"),
    );
    return {
      title:
        own.length > 1 && key.startsWith("login:")
          ? providerName(loginProvider(first!.provider)!)
          : rowTitle(first!).title,
      rows: own,
    };
  });
}
