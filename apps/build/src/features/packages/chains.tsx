import type { FC, SVGProps } from "react";
import {
  CHAIN_NAMES,
  wildcardFamily,
  packageChainLabel,
} from "@aomi-labs/client";
import {
  EthereumIcon,
  SolanaIcon,
  getChainIcon,
} from "@aomi-labs/widget/host-composition";

/** The chain ids of the registry's chain names (`registry::agent::CHAINS`) that have one. */
const CHAIN_IDS: Record<string, number> = {
  ethereum: 1,
  sepolia: 11155111,
  arbitrum: 42161,
  optimism: 10,
  polygon: 137,
  base: 8453,
  megaeth: 4326,
  robinhood: 4663,
  monad: 143,
  "monad-testnet": 10143,
  arc: 5042,
  "arc-testnet": 5042002,
};

type ChainView = { label: string; Icon?: FC<SVGProps<SVGSVGElement>> };

/** Named networks keep their existing mark. Wildcards use the family mark. */
export function chainView(name: string): ChainView {
  const family = wildcardFamily(name);
  if (family)
    return {
      label: packageChainLabel(name),
      Icon: family === "evm" ? EthereumIcon : SolanaIcon,
    };
  if (name === "solana") return { label: "Solana", Icon: SolanaIcon };
  const id = CHAIN_IDS[name];
  return id
    ? { label: CHAIN_NAMES[id] ?? name, Icon: getChainIcon(id) }
    : { label: name };
}

/** Compact rows keep wildcard labels alongside their family icons. */
export function Chains({
  chains,
  compact = false,
}: {
  chains: string[];
  compact?: boolean;
}) {
  return (
    <span
      className={
        compact
          ? "text-aomi-fg flex min-w-0 flex-wrap items-center gap-1.5"
          : "inline-flex flex-wrap items-center justify-end gap-x-3 gap-y-1"
      }
    >
      {chains.map((name) => {
        const { label, Icon } = chainView(name);
        if (compact && !wildcardFamily(name))
          return Icon ? (
            <Icon key={name} role="img" aria-label={label} className="size-4" />
          ) : (
            <span key={name} className="type-meta">
              {label}
            </span>
          );
        return (
          <span key={name} className="inline-flex items-center gap-1.5">
            {Icon ? <Icon aria-hidden className="size-4 shrink-0" /> : null}
            {label}
          </span>
        );
      })}
    </span>
  );
}
