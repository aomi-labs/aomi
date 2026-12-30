import { CHAIN_NAMES } from "./chains";

/** EVM chain words from the package vocabulary. */
export const PACKAGE_EVM_CHAINS: ReadonlyMap<string, number> = new Map<
  string,
  number
>([
  ["ethereum", 1],
  ["sepolia", 11155111],
  ["arbitrum", 42161],
  ["arbitrum-sepolia", 421614],
  ["optimism", 10],
  ["polygon", 137],
  ["base", 8453],
  ["base-sepolia", 84532],
  ["megaeth", 4326],
  ["robinhood", 4663],
  ["robinhood-testnet", 46630],
  ["monad", 143],
  ["monad-testnet", 10143],
  ["arc", 5042],
  ["arc-testnet", 5042002],
  ["unifi-testnet", 2092151908],
  ["bsc", 56],
  ["gnosis", 100],
  ["unichain", 130],
  ["zksync-era", 324],
  ["worldchain", 480],
  ["stable", 988],
  ["hyperevm", 999],
  ["plasma", 9745],
  ["tempo", 4217],
  ["avalanche", 43114],
  ["katana", 747474],
]);

export function wildcardFamily(chain: string): "evm" | "svm" | undefined {
  if (chain === "evm" || chain === "evm:*") return "evm";
  if (chain === "svm" || chain === "svm:*") return "svm";
}

/** The Solana cluster a chain word names: the host's exact networks
 * `solana:<cluster>`, and the older bare `solana` for mainnet. */
export function solanaCluster(chain: string): string | undefined {
  if (chain === "solana") return "mainnet";
  if (chain.startsWith("solana:") && chain.length > 7) return chain.slice(7);
}

/** One spelling per network, so `solana` and `solana:mainnet` are the same one. */
export function packageChainKey(chain: string): string {
  const cluster = solanaCluster(chain);
  return cluster ? `solana:${cluster}` : chain;
}

/** The family of a chain word or wildcard; `undefined` for an unknown word. */
export function packageChainFamily(chain: string): "evm" | "svm" | undefined {
  return (
    wildcardFamily(chain) ??
    (solanaCluster(chain)
      ? "svm"
      : PACKAGE_EVM_CHAINS.has(chain)
        ? "evm"
        : undefined)
  );
}

const titleCase = (word: string) =>
  word
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

/** A chain word as people read it: `base` → Base, `unifi-testnet` → Unifi
 * Testnet, `solana:mainnet` → Solana, `solana:devnet` → Solana Devnet,
 * `evm:*` → All EVM chains. */
export function packageChainLabel(chain: string): string {
  switch (wildcardFamily(chain)) {
    case "evm":
      return "All EVM chains";
    case "svm":
      return "All Solana chains";
  }
  const cluster = solanaCluster(chain);
  if (cluster)
    return cluster === "mainnet" ? "Solana" : `Solana ${titleCase(cluster)}`;
  const id = PACKAGE_EVM_CHAINS.get(chain);
  if (id && CHAIN_NAMES[id]) return CHAIN_NAMES[id];
  return titleCase(chain);
}

/** Balances inside a package's own service, such as an exchange, sit on the
 * chain `service:<publisher>:<package>:<network>`. */
export const serviceChain = (service: { package: string; network: string }) =>
  `service:${service.package.replace("/", ":")}:${service.network}`;

export function chainService(chain: string) {
  const [kind, publisher, name, network] = chain.split(":");
  return kind === "service" && publisher && name && network
    ? { package: `${publisher}/${name}`, name: titleCase(name), network }
    : null;
}

/** What a test network holds is shown, and counts in no total. */
export const isTestnetService = (chain: string) =>
  chain.startsWith("service:") && chain.endsWith(":testnet");

/** "Hyperliquid", or "Hyperliquid Testnet" off mainnet. */
export const serviceName = (service: { name: string; network: string }) =>
  service.network === "mainnet"
    ? service.name
    : `${service.name} ${titleCase(service.network)}`;

/** Network labels for token deployments and portfolio rows in chat. */
export function tokenChainLabel(chain: string): string {
  const service = chainService(chain);
  if (service) return serviceName(service);
  if (chain.startsWith("solana:")) {
    const cluster = chain.replace(/^(?:solana[:-])+/, "");
    return /^(?:devnet|testnet|localnet)$/.test(cluster)
      ? packageChainLabel("solana:" + cluster)
      : "Solana";
  }
  if (!chain.startsWith("eip155:")) return chain;
  const reference = chain.slice(7);
  const id = Number(reference);
  if (CHAIN_NAMES[id]) return CHAIN_NAMES[id];
  // Portfolio includes package networks outside the wallet switcher.
  for (const [name, chainId] of PACKAGE_EVM_CHAINS)
    if (chainId === id) return packageChainLabel(name);
  return `Chain ${reference}`;
}

/** Whether a row serving `chains` runs on `selected`: the same network (any
 * spelling), or a wildcard of its family. */
export function matchesPackageChain(
  chains: readonly string[],
  selected: string,
): boolean {
  const family = packageChainFamily(selected);
  const key = packageChainKey(selected);
  return chains.some(
    (chain) =>
      packageChainKey(chain) === key ||
      (family !== undefined && wildcardFamily(chain) === family),
  );
}
