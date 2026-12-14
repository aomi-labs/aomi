import {
  PACKAGE_EVM_CHAINS,
  normalizeSolanaCluster,
  parseChainId,
} from "@aomi-labs/client";
import type { PortfolioContextValue } from "@/portfolio/portfolio-context";
import {
  addressKey,
  chainName,
  formatUsd,
  formatAmount,
} from "@/portfolio/model";
import { LegMark, MarkStack } from "@/portfolio/parts";
import { traceIcon } from "@/thread/trace-icons";
import type { PickerItem } from "./model";
import { positionMark } from "./positions";
import { registryTokenMark } from "./tokens";

const unique = <T,>(items: T[]) => (items.length === 1 ? items[0] : undefined);

type Reference = {
  Icon?: PickerItem["Icon"];
  description?: string;
  holding?: string;
};

// Resolve presentation from the same identities as composer tags. The caller
// keeps the original ID, including case-sensitive mints and position keys.
export function resolveReference(
  id: string,
  label: string,
  catalog: readonly PickerItem[],
  portfolio?: Pick<PortfolioContextValue, "tokens" | "positions"> | null,
): Reference {
  const value = id.slice(id.indexOf(":") + 1);
  if (id.startsWith("position:")) {
    const position = unique(
      (portfolio?.positions ?? []).filter((r) => r.position.key === value),
    )?.position;
    if (!position) return {};
    const assets = position.legs.filter((leg) => leg.role === "underlying");
    return {
      Icon:
        assets.length === 2
          ? () => (
              <MarkStack
                marks={assets.map((leg) => (
                  <LegMark key={leg.asset} leg={leg} className="size-4" />
                ))}
              />
            )
          : positionMark(position),
      description: chainName(position.chain),
      holding: position.usd == null ? undefined : formatUsd(position.usd),
    };
  }
  const match = unique(
    catalog.filter((item) =>
      item.kind === "wallet"
        ? id.startsWith("wallet:") && item.walletIds?.includes(value)
        : (item.kind === "package" || item.kind === "chain") &&
          (item.key === id ||
            item.id === id ||
            (item.kind === "package" && id.startsWith(item.key + "/")) ||
            (!id.includes(":") &&
              item.label.toLowerCase() === label.toLowerCase())),
    ),
  );
  if (match) return { Icon: match.Icon };
  if (id.startsWith("package:") || id.startsWith("chain:"))
    return { Icon: traceIcon(id) };

  // Older prompts used a bare ticker as both ID and label. Never infer a
  // deployment from a ticker or give arbitrary text a financial identity.
  const bare =
    !id.includes(":") &&
    /^[A-Z0-9][A-Z0-9.]{1,14}$/.test(label) &&
    id.toUpperCase() === label;
  if (!id.startsWith("token:") && !bare) return {};
  const [network, address] = value.split("/");
  const evm =
    parseChainId(network) ?? PACKAGE_EVM_CHAINS.get(network.toLowerCase());
  const chain = evm
    ? `eip155:${evm}`
    : (normalizeSolanaCluster(network) ?? network);
  const matches = (portfolio?.tokens ?? []).filter((t) =>
    address
      ? t.rows.some(
          ({ token }) =>
            token.chain === chain &&
            addressKey(token.address) === addressKey(address),
        )
      : [t.symbol, t.name].some(
          (s) => s?.toLowerCase() === value.toLowerCase(),
        ),
  );
  if (matches.length > 1) return {};
  const group = unique(matches);
  const symbol =
    group?.symbol ?? (address ? label.split(/\s+/)[0] : bare ? label : value);
  const amount =
    address && group && group.rows.length > 1 ? null : group?.amount;
  return {
    Icon:
      group?.icon && group.icon !== "token:generic"
        ? traceIcon(group.icon, undefined, { symbol })
        : registryTokenMark(symbol, address ? { chain, address } : undefined),
    description: address ? chainName(chain) : (group?.name ?? undefined),
    holding: amount == null ? undefined : formatAmount(amount) + " " + symbol,
  };
}
