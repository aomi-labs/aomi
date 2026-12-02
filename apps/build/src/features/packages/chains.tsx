import type { FC, SVGProps } from "react";
import {
  CHAIN_NAMES,
  PACKAGE_EVM_CHAINS,
  packageChainLabel,
  wildcardFamily,
} from "@aomi-labs/client";
import {
  EthereumIcon,
  SolanaIcon,
  getChainIcon,
} from "@aomi-labs/widget/host-composition";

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
  const id = PACKAGE_EVM_CHAINS.get(name);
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
