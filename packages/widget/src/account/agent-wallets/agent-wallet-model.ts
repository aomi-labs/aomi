import {
  CHAIN_NAMES,
  CHAINS_BY_ID,
  SUPPORTED_CHAINS,
  parseWalletRef,
  type AomiAgentWallet,
  type AomiAgentWalletBalances,
} from "@aomi-labs/client";
import type { WalletFamily } from "@/wallet/types";
import type { WalletRow } from "@/wallet/composer/wallet-state";

/** How many agent wallets the Account tab shows before "Show all". */
export const SHOWN_AGENT_WALLETS = 3;

export const familyName = (family: WalletFamily) =>
  family === "evm" ? "EVM" : "SVM";

/** What an agent wallet's network fee costs the user: only Ethereum's comes
 * from the wallet's own coin, Aomi pays the rest. */
export const paysOwnGas = (chain: number | string) => String(chain) === "1";

/** Shared by the wallet menu and Manage, even if a key has no deposit address. */
export function walletCapabilities(wallet: AomiAgentWallet) {
  const { delegation } = wallet;
  const archived = wallet.archived_at !== null;
  const expired = delegation && delegation.expires_at_ms <= Date.now();
  const active = !delegation || (delegation.status === "active" && !expired);
  const disconnected =
    delegation?.status === "disabled" || delegation?.status === "revoked";
  return {
    funds:
      !delegation && (wallet.addresses.length > 0 || Boolean(wallet.pending)),
    rename: !delegation && !archived,
    archive: !delegation,
    pause: !archived && !expired && !disconnected,
    permissions: !delegation || (!archived && active),
    rules: !delegation && !archived,
    disconnect: Boolean(delegation && !archived && !disconnected),
    attention:
      delegation?.status === "revoked"
        ? "Revoked"
        : disconnected
          ? "Disconnected"
          : expired
            ? "Expired"
            : !active
              ? "Needs attention"
              : undefined,
  };
}

/** The wallet kit's rows for this agent wallet's addresses, EVM first. */
export function walletRows(
  wallet: AomiAgentWallet,
  rows: readonly WalletRow[],
): WalletRow[] {
  if (wallet.delegation) return [];
  return wallet.addresses.flatMap((address) => {
    const id = parseWalletRef(address.wallet_id);
    const row = rows.find(
      (candidate) =>
        candidate.kind === "agent" && candidate.linkedWalletId === id,
    );
    return row ? [row] : [];
  });
}

/**
 * Unarchived wallets, most recently used first (the server's order), cut to
 * `limit` with the active one always kept in.
 */
export function shownWallets(
  wallets: readonly AomiAgentWallet[],
  isActive: (wallet: AomiAgentWallet) => boolean,
  limit = SHOWN_AGENT_WALLETS,
): AomiAgentWallet[] {
  const shown = wallets.slice(0, limit);
  const active = wallets.find(isActive);
  if (!active || shown.includes(active)) return shown;
  return [...shown.slice(0, limit - 1), active];
}

export type EvmNetwork = { id: number; name: string };

/** The mainnets an EVM address of the user's own works on. */
export const EVM_NETWORKS: readonly EvmNetwork[] = SUPPORTED_CHAINS.filter(
  (chain) => !CHAINS_BY_ID[chain.id]?.testnet && chain.id !== 31337,
).map(({ id, name }) => ({ id, name }));

/** The networks an EVM agent wallet works on. */
export const AGENT_NETWORKS: readonly EvmNetwork[] = [
  1, 8453, 42161, 10, 137, 56, 43114, 4663, 143, 4326, 5042,
].map((id) => ({ id, name: CHAIN_NAMES[id]! }));

/** `networks` without those an agent wallet can't send on. */
export const walletNetworks = (balances: AomiAgentWalletBalances) =>
  balances.networks.filter(
    ({ chain_id }) =>
      typeof chain_id === "string" ||
      AGENT_NETWORKS.some(({ id }) => id === chain_id),
  );

/** Any asset with a nonzero amount on a network that could be read. */
export const holdsFunds = (balances: readonly AomiAgentWalletBalances[]) =>
  balances.some((balance) =>
    balance.networks.some((network) =>
      network.assets.some((asset) => Number(asset.amount) > 0),
    ),
  );
