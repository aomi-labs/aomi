"use client";

import type {
  ConnectedWallet,
  PrivyClientConfig,
  usePrivy,
} from "@privy-io/react-auth";
import type { useSolanaWallets } from "@privy-io/react-auth/solana";
import type { useSmartWallets } from "@privy-io/react-auth/smart-wallets";
import type { Chain } from "viem";
import { formatAuthMethod } from "@/wallet/identity";
import type { AomiLoginMethod, AomiWalletOption } from "@/wallet/types";
import type { AuthMethodId } from "@/wallet/config/types";

export type PrivyHook = ReturnType<typeof usePrivy>;
export type PrivyAccessTokenHook = PrivyHook & {
  getAccessToken?: () => Promise<string | null>;
};
export type SmartWalletsHook = ReturnType<typeof useSmartWallets>;
export type SolanaWalletsHook = ReturnType<typeof useSolanaWallets>;
export type PrivyUser = PrivyHook["user"];
export type PrivySolanaWallet = SolanaWalletsHook["wallets"][number];
export type PrivyConnectedWallet = ConnectedWallet;
export type PrivyEmbeddedEvmUserWallet = {
  id?: string | null;
  address: string;
  chainType?: string;
  walletClientType?: string;
  connectorType?: string;
  imported?: boolean;
};

const AOMI_LOGIN_METHODS = new Set<AomiLoginMethod>([
  "google",
  "apple",
  "facebook",
  "x",
  "discord",
  "github",
  "farcaster",
  "telegram",
  "email",
  "phone",
  "wagmi",
  "passkey",
  "wallet",
]);

/** Privy embedded EVM wallet client types. `privy` (v1) and `privy-v2` (v2)
 *  are the values `ConnectedWallet.walletClientType` takes for embedded
 *  wallets created within Privy's app (as documented on the `Wallet` type:
 *  "If the value is `privy`, then this is a privy embedded wallet"). External
 *  wallets (MetaMask, Rainbow, …) carry their own client type. */
const PRIVY_EMBEDDED_CLIENT_TYPES = new Set(["privy", "privy-v2"]);

/** The connected EOA must match the selected identity's wallet. */
export function pickPrivyEmbeddedEvmWallet(
  wallets: readonly ConnectedWallet[],
  owner?: string,
): ConnectedWallet | undefined {
  const matches = wallets.filter(
    (wallet) =>
      wallet.type === "ethereum" &&
      !wallet.imported &&
      PRIVY_EMBEDDED_CLIENT_TYPES.has(wallet.walletClientType) &&
      (!owner || wallet.address.toLowerCase() === owner.toLowerCase()),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

function isPrivyEmbeddedEvmUserWallet(
  wallet: unknown,
): wallet is PrivyEmbeddedEvmUserWallet {
  if (!wallet || typeof wallet !== "object") return false;
  const candidate = wallet as PrivyEmbeddedEvmUserWallet;
  return (
    typeof candidate.address === "string" &&
    /^0x[0-9a-fA-F]{40}$/.test(candidate.address) &&
    candidate.imported !== true &&
    (candidate.chainType === undefined ||
      candidate.chainType === "ethereum" ||
      candidate.chainType === "evm") &&
    (candidate.walletClientType === undefined ||
      PRIVY_EMBEDDED_CLIENT_TYPES.has(candidate.walletClientType))
  );
}

export function pickPrivyEmbeddedEvmUserWallet(
  user: PrivyUser,
): PrivyEmbeddedEvmUserWallet | undefined {
  if (!user) return undefined;
  const direct = (user as { wallet?: unknown }).wallet;
  if (isPrivyEmbeddedEvmUserWallet(direct)) return direct;
  const linked = ((user as { linkedAccounts?: unknown[] }).linkedAccounts ??
    []) as unknown[];
  const matches = linked.filter(isPrivyEmbeddedEvmUserWallet);
  return matches.length === 1 ? matches[0] : undefined;
}

function asAomiLoginMethod(
  value: string | undefined,
): AomiLoginMethod | undefined {
  return value && AOMI_LOGIN_METHODS.has(value as AomiLoginMethod)
    ? (value as AomiLoginMethod)
    : undefined;
}

export function inferPrivyAuthMethod(
  user: PrivyUser,
): AomiLoginMethod | undefined {
  if (!user) return undefined;
  const accountTypePriority: Array<[string, AomiLoginMethod]> = [
    ["google_oauth", "google"],
    ["github_oauth", "github"],
    ["apple_oauth", "apple"],
    ["discord_oauth", "discord"],
    ["twitter_oauth", "x"],
    ["telegram", "telegram"],
    ["farcaster", "farcaster"],
    ["email", "email"],
    ["phone", "phone"],
    ["wallet", "wagmi"],
  ];
  const linked = (user.linkedAccounts ?? []) as Array<{ type?: string }>;
  for (const [privyType, label] of accountTypePriority) {
    if (linked.some((acc) => acc?.type === privyType)) return label;
  }
  const first = linked[0]?.type;
  return asAomiLoginMethod(
    typeof first === "string" ? first.toLowerCase() : undefined,
  );
}

export function inferPrivyPrimaryLabel(user: PrivyUser): string | undefined {
  if (!user) return undefined;
  const u = user as unknown as {
    email?: { address?: string };
    google?: { email?: string };
    apple?: { email?: string };
    discord?: { username?: string };
    twitter?: { username?: string };
    github?: { username?: string };
    telegram?: { username?: string; firstName?: string };
    farcaster?: { username?: string; displayName?: string };
    phone?: { number?: string };
  };
  return (
    u.email?.address ??
    u.google?.email ??
    u.apple?.email ??
    u.discord?.username ??
    u.twitter?.username ??
    u.github?.username ??
    u.telegram?.username ??
    u.telegram?.firstName ??
    u.farcaster?.username ??
    u.farcaster?.displayName ??
    u.phone?.number ??
    undefined
  );
}

export function privyLoginMethodsToOptions(
  methods: PrivyClientConfig["loginMethods"] | undefined,
): AomiWalletOption[] {
  const enabledMethods = (methods ?? [])
    .map((method) =>
      asAomiLoginMethod(
        method === "twitter"
          ? "x"
          : method === "sms"
            ? "phone"
            : String(method),
      ),
    )
    .filter((method): method is AomiLoginMethod => Boolean(method));

  if (enabledMethods.length === 0) return [];

  return [
    {
      id: "privy",
      label:
        enabledMethods.length === 1
          ? `Continue with ${formatAuthMethod(enabledMethods[0])}`
          : "Continue with Privy",
      family: "multichain",
      kind: "social",
      status: "available",
      ready: true,
      description: "Fast account sign-in",
    },
  ];
}

export function toPrivyLoginMethods(
  methods: readonly AuthMethodId[] | undefined,
): PrivyClientConfig["loginMethods"] | undefined {
  if (!methods) return undefined;
  type PrivyLoginMethod = NonNullable<
    PrivyClientConfig["loginMethods"]
  >[number];
  const map = {
    apple: "apple",
    discord: "discord",
    email: "email",
    farcaster: "farcaster",
    github: "github",
    google: "google",
    passkey: "passkey",
    phone: "sms",
    telegram: "telegram",
    wallet: "wallet",
    x: "twitter",
  } as const satisfies Partial<Record<AuthMethodId, PrivyLoginMethod>>;
  const resolved: PrivyLoginMethod[] = [];
  for (const method of methods) {
    const loginMethod = map[method];
    if (loginMethod) resolved.push(loginMethod);
  }
  return resolved.length ? resolved : undefined;
}

/**
 * Single source of truth for the Privy client config shared by the standalone
 * `AomiPrivyProvider` and the additive `PrivyAuthLayer`. The standalone provider
 * passes the extra `defaultChain`/`supportedChains`/`walletConnectProjectId`
 * fields; the additive layer omits them.
 */
export function buildPrivyClientConfig(opts: {
  appLogoUrl?: string;
  appName?: string;
  loginMethods?: PrivyClientConfig["loginMethods"];
  defaultChain?: Chain;
  supportedChains?: readonly Chain[];
  walletConnectProjectId?: string;
  /** Disable only when the surrounding wallet kit owns the external connector. */
  walletConnectEnabled?: boolean;
}): PrivyClientConfig {
  return {
    appearance: {
      walletList:
        opts.walletConnectEnabled === false
          ? ["detected_wallets", "metamask"]
          : ["detected_wallets", "metamask", "wallet_connect"],
      logo: opts.appLogoUrl,
    },
    embeddedWallets: {
      ethereum: { createOnLogin: "all-users" },
      solana: { createOnLogin: "all-users" },
    },
    loginMethods: opts.loginMethods,
    ...(opts.walletConnectEnabled === false
      ? { externalWallets: { walletConnect: { enabled: false } } }
      : {}),
    ...(opts.defaultChain ? { defaultChain: opts.defaultChain } : {}),
    ...(opts.supportedChains
      ? { supportedChains: opts.supportedChains as unknown as Chain[] }
      : {}),
    ...(opts.walletConnectProjectId
      ? { walletConnectCloudProjectId: opts.walletConnectProjectId }
      : {}),
    ...(opts.appName ? { appName: opts.appName } : {}),
  } as PrivyClientConfig;
}
