import {
  CHAINS_BY_ID,
  isTestnetChain,
  normalizeSolanaCluster,
} from "@aomi-labs/client";
import {
  gnosis,
  katana,
  stable,
  unichain,
  worldchain,
  zkSync,
} from "viem/chains";

/**
 * The networks a list shows: main networks only, unless there are no others.
 * A testnet appears where it is in use (a transaction, a chosen network) or
 * searched for, never as one more entry to read past.
 */
export function mainNetworks<T>(
  networks: readonly T[],
  name: (network: T) => string,
): T[] {
  const main = networks.filter(
    (network) => !isTestnetChain({ id: 0, name: name(network) }),
  );
  return main.length ? main : [...networks];
}

// Additional package and explorer networks. These do not enable wallet
// execution. A network with no single known fee token gets no gas label.
const extraMainnets = new Map<number, string>(
  [gnosis, katana, stable, unichain, worldchain, zkSync].map(
    (chain) => [chain.id, chain.nativeCurrency.symbol] as const,
  ),
);
const extraTestnets = new Map<number, string>([
  [5, "ETH"], // Goerli
  [46630, "ETH"], // Robinhood Testnet
  [2092151908, "ETH"], // UniFi Testnet
]);

// A network ticker (BASE, ARB, OP) identifies the network in search.
export function evmGasToken(id: number) {
  return (
    CHAINS_BY_ID[id]?.nativeCurrency.symbol ??
    extraMainnets.get(id) ??
    extraTestnets.get(id)
  );
}

export function gasToken(chain: string) {
  if (chain.startsWith("solana:") && normalizeSolanaCluster(chain))
    return "SOL";
  if (/^eip155:\d+$/.test(chain)) return evmGasToken(Number(chain.slice(7)));
}

/** Portfolio asset identity, excluding test and local currencies. */
export function gasAsset(chain: string) {
  if (normalizeSolanaCluster(chain) === "solana:mainnet")
    return "solana:mainnet-beta/native";
  if (!/^eip155:\d+$/.test(chain)) return;
  const id = Number(chain.slice(7));
  const network = CHAINS_BY_ID[id];
  if (extraMainnets.has(id) || (network && !network.testnet && id !== 31337))
    return chain + "/native";
}

type EvmNetworkMetadata = {
  id: number;
  sourceId?: number;
  nativeCurrency?: { symbol?: string };
};

const KNOWN_L2_CHAIN_IDS = new Set([
  10, 42161, 8453, 84532, 59141, 59144, 4663, 4326,
]);

function networkLayer(
  chain: EvmNetworkMetadata,
): "L1" | "L2" | "Local" | "PoS" {
  if (chain.id === 31337) return "Local";
  if (chain.id === 137) return "PoS";
  if (chain.sourceId != null || KNOWN_L2_CHAIN_IDS.has(chain.id)) return "L2";
  return "L1";
}

export function evmNetworkDescription(chain: EvmNetworkMetadata): string {
  const symbol = chain.nativeCurrency?.symbol || evmGasToken(chain.id);
  const layer = networkLayer(chain);
  return symbol ? `${layer} · ${symbol}` : layer;
}
