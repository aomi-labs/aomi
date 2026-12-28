import type { FC, SVGProps } from "react";
import {
  PACKAGE_EVM_CHAINS,
  packageChainFamily,
  packageChainLabel,
  wildcardFamily,
} from "@aomi-labs/client";
import {
  EthereumIcon,
  SolanaIcon,
  getChainIcon,
  mainNetworks,
} from "@aomi-labs/widget/host-composition";

const SHORT_FAMILY = { evm: "All EVM", svm: "All Solana" };

type ChainView = { label: string; Icon?: FC<SVGProps<SVGSVGElement>> };

/** Named networks keep their existing mark. Wildcards use the family mark. */
export function chainView(name: string): ChainView {
  const family = wildcardFamily(name);
  const label = packageChainLabel(name);
  if (family)
    return { label, Icon: family === "evm" ? EthereumIcon : SolanaIcon };
  // Every Solana cluster (`solana:mainnet`, `solana:devnet`, …) has its mark.
  if (packageChainFamily(name) === "svm") return { label, Icon: SolanaIcon };
  const id = PACKAGE_EVM_CHAINS.get(name);
  return { label, Icon: id ? getChainIcon(id) : undefined };
}

/** Compact rows give a wildcard its family icon and a short label on one line. */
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
          ? "text-aomi-fg flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5"
          : "inline-flex flex-wrap items-center justify-end gap-x-3 gap-y-1"
      }
    >
      {mainNetworks(chains, (name) => name).map((name) => {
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
          <span
            key={name}
            title={compact ? label : undefined}
            className="inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {Icon ? <Icon aria-hidden className="size-4 shrink-0" /> : null}
            {compact ? SHORT_FAMILY[wildcardFamily(name)!] : label}
          </span>
        );
      })}
    </span>
  );
}
