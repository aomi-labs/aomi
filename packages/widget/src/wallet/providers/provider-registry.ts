"use client";

import type { ReactNode } from "react";
import type {
  AccountConfig,
  AuthConfig,
  AomiWalletKitProviderInput,
  AomiWalletKitProviderProps,
  ExecutionConfig,
  ProvidersConfig,
} from "@/wallet/config/types";
import type { SvmNetworkOption } from "@/wallet/types";
import type { Chain } from "viem";
import { privyConfig } from "./privy/privy-config";
import { loadPrivyAdapter } from "./sdk-loaders";
import type { SafeSvmWalletState } from "@/wallet/runtime/svm/wallet-runtime";

/**
 * A wallet provider adapter. Knows how to render itself from the normalized
 * capability config, and optionally how to recognize its ergonomic sugar form.
 * Registering one lets `AomiWalletKitProvider` resolve a provider by id instead
 * of branching on hardcoded provider names — adding a provider is a
 * `registerWalletProvider(...)` call, not a new `if` in the router.
 *
 */
export type WalletProviderAdapter = {
  id: string;
  /** Stable public tenant identifier. A change discards the old SDK and its runtime. */
  instanceId?: (providers?: ProvidersConfig) => string | undefined;
  /** Loads the SDK-backed adapter; absent once the adapter itself is registered. */
  load?: () => Promise<WalletProviderAdapter>;
  /** Mounts the provider SDK. It stays mounted once loaded and reports a startup failure. */
  wrap?: (props: {
    auth?: AuthConfig;
    children: ReactNode;
    providers?: ProvidersConfig;
    /** The host's EVM networks, so the SDK's own wallets can switch to them. */
    supportedChains?: readonly Chain[];
    onFailure?: (message: string | null) => void;
  }) => ReactNode;
  isAvailable?: (props: {
    auth?: AuthConfig;
    providers?: ProvidersConfig;
  }) => boolean;
  renderComposer?: (props: {
    account?: AccountConfig;
    auth?: AuthConfig;
    children: ReactNode;
    execution?: ExecutionConfig;
    externalSvmWallet: SafeSvmWalletState;
    providers?: ProvidersConfig;
    solanaRuntimeConfig?: {
      cluster: SvmNetworkOption["cluster"];
      rpcHttpUrl: string;
      rpcWsUrl?: string;
      preferDirectSend: boolean;
    };
    supportedChains: readonly Chain[];
    supportedSolanaNetworks: readonly SvmNetworkOption[];
    selectedSolanaNetwork?: SvmNetworkOption;
    setSelectedSolanaNetworkId: (networkId: string) => void;
  }) => ReactNode;
  detectSugar?: (
    input: AomiWalletKitProviderInput,
  ) => AomiWalletKitProviderProps | null;
};

/** Retry after a failed load instead of caching the rejection. */
function loadOnce(
  load: () => Promise<WalletProviderAdapter>,
): () => Promise<WalletProviderAdapter> {
  let loading: Promise<WalletProviderAdapter> | undefined;
  return () =>
    (loading ??= load().catch((error) => {
      loading = undefined;
      throw error;
    }));
}

// Privy loads on demand when `auth` selects it; its eager entry point replaces
// this with an adapter that needs no load.
const registry = new Map<string, WalletProviderAdapter>([
  ["privy", { ...privyConfig, load: loadOnce(loadPrivyAdapter) }],
]);

export function registerWalletProvider(adapter: WalletProviderAdapter): void {
  registry.set(adapter.id, adapter);
}

export function getWalletProvider(
  id: string,
): WalletProviderAdapter | undefined {
  return registry.get(id);
}

/** A shorthand can only be interpreted by the explicitly selected adapter. */
export function detectProviderSugar(
  input: AomiWalletKitProviderInput,
): AomiWalletKitProviderProps | null {
  return input.auth
    ? (getWalletProvider(input.auth.provider)?.detectSugar?.(input) ?? null)
    : null;
}

/** Hover or focus can warm a provider SDK without changing account state. */
export async function preloadWalletProvider(id: string): Promise<void> {
  await getWalletProvider(id)?.load?.();
}
