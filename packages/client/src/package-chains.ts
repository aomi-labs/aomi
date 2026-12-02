import { CHAIN_NAMES } from "./chains";

/** EVM chain words from the package vocabulary. */
export const PACKAGE_EVM_CHAINS: ReadonlyMap<string, number> = new Map<
  string,
  number
>([
  ["ethereum", 1],
  ["sepolia", 11155111],
  ["arbitrum", 42161],
  ["optimism", 10],
  ["polygon", 137],
  ["base", 8453],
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
  ["tempo", 4217],
  ["avalanche", 43114],
  ["katana", 747474],
]);

export function wildcardFamily(chain: string): "evm" | "svm" | undefined {
  if (chain === "evm" || chain === "evm:*") return "evm";
  if (chain === "svm" || chain === "svm:*") return "svm";
}

/** A chain word as people read it: `base` → Base, `unifi-testnet` → Unifi Testnet, `evm:*` → All EVM chains. */
export function packageChainLabel(chain: string): string {
  switch (wildcardFamily(chain)) {
    case "evm":
      return "All EVM chains";
    case "svm":
      return "All Solana chains";
  }
  if (chain === "solana") return "Solana";
  const id = PACKAGE_EVM_CHAINS.get(chain);
  if (id && CHAIN_NAMES[id]) return CHAIN_NAMES[id];
  return chain
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function matchesPackageChain(
  chains: readonly string[],
  selected: string,
): boolean {
  const family =
    wildcardFamily(selected) ??
    (selected === "solana"
      ? "svm"
      : PACKAGE_EVM_CHAINS.has(selected)
        ? "evm"
        : undefined);
  return chains.some(
    (chain) =>
      chain === selected ||
      (family !== undefined && wildcardFamily(chain) === family),
  );
}
