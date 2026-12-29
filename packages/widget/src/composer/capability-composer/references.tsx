import { serviceName } from "@/icons/service-mark";
import { MarkStack } from "@/icons/mark-stack";
import {
  parseAomiReference,
  referenceChain,
  shortAddress,
  normalizeSolanaCluster,
} from "@aomi-labs/client";
import { formatUnits } from "viem";
import type { PortfolioContextValue } from "@/portfolio/portfolio-context";
import {
  formatUsd,
  addressKey,
  walletTitle,
  packageName,
} from "@aomi-labs/client/trace";
import { positionAmount, positionTitle } from "@/portfolio/model";
import { LegMark } from "@/portfolio/parts";
import { traceIcon } from "@/thread/trace-icons";
import type { PickerItem } from "./model";
import { positionMark } from "./positions";
import { registryTokenMark } from "./tokens";
import { formatAmount } from "@/lib/format";

const unique = <T,>(items: T[]) => (items.length === 1 ? items[0] : undefined);

type Reference = {
  Icon?: PickerItem["Icon"];
  description?: string;
  label?: string;
  holding?: string;
  usd?: string;
  priceUsd?: number;
  exact?: string;
  chain?: string;
  wallet?: string;
  owner?: string;
  WalletIcon?: PickerItem["Icon"];
};

// Resolve presentation from the same identities as composer tags. The caller
// keeps the original ID, including case-sensitive mints and position keys.
export function resolveReference(
  id: string,
  label: string,
  catalog: readonly PickerItem[],
  portfolio?: Pick<PortfolioContextValue, "tokens" | "positions"> | null,
): Reference {
  const ref = parseAomiReference(id);
  if (ref?.kind === "asset") id = "token:" + ref.value;
  const value = id.slice(id.indexOf(":") + 1);
  if (id.startsWith("position:")) {
    const row = unique(
      (portfolio?.positions ?? []).filter((r) => r.position.key === value),
    );
    if (!row) return {};
    const { position, wallet } = row;
    const location = position.location;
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
          : positionMark(
              position,
              catalog.filter((item) => item.kind === "package"),
            ),
      label: positionTitle(position),
      chain: position.chain ?? undefined,
      owner: row.address,
      wallet: walletTitle(wallet),
      description: location
        ? serviceName(location)
        : packageName(position.package),
      holding:
        position.usd == null && !location
          ? undefined
          : positionAmount(position),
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
  const holding = id.startsWith("holding:");
  if (!holding && !id.startsWith("token:") && !bare) return {};
  const parts = value.split("/");
  const owner = holding ? parts.shift() : undefined;
  const [network, address] = parts;
  if (holding && (!owner || !address || parts.length !== 2)) return {};
  const chain = referenceChain(network) ?? network;
  const sameDeployment = (token: { chain: string; address: string }) =>
    (normalizeSolanaCluster(token.chain) ?? token.chain) === chain &&
    addressKey(token.address) === addressKey(address);
  const matches = (portfolio?.tokens ?? []).filter((t) =>
    address
      ? t.rows.some(({ token }) => sameDeployment(token))
      : [t.symbol, t.name].some(
          (s) => s?.toLowerCase() === value.toLowerCase(),
        ),
  );
  if (matches.length > 1) return {};
  const group = unique(matches);
  const symbol =
    group?.symbol ?? (address ? label.split(/\s+/)[0] : bare ? label : value);
  const Icon =
    group?.icon && group.icon !== "token:generic"
      ? traceIcon(group.icon, undefined, { symbol })
      : registryTokenMark(symbol, address ? { chain, address } : undefined);
  // A token is an asset, even if the viewer happens to own it. Only a
  // holding can attach a balance, and only from this wallet and deployment.
  if (!owner)
    return {
      Icon,
      chain: address ? chain : undefined,
      priceUsd: address
        ? group?.rows.find(({ token }) => sameDeployment(token) && token.price)
            ?.token.price?.usd
        : group?.price?.usd,
      description: address ? undefined : (group?.name ?? undefined),
    };
  const wallet = unique(
    catalog.filter(
      (item) =>
        item.kind === "wallet" &&
        (item.walletIds?.includes(owner) ||
          item.walletAddresses?.some(
            (address) => addressKey(address) === addressKey(owner),
          )),
    ),
  );
  const holder =
    wallet?.walletAddresses?.[wallet.walletIds?.indexOf(owner) ?? -1] ?? owner;
  const row = unique(
    (group?.rows ?? []).filter(
      (r) =>
        addressKey(r.address) === addressKey(holder) && sameDeployment(r.token),
    ),
  );
  // Some receipts live only in Positions. Only the held leg represents
  // wallet units. Underlying assets and the position valuation do not.
  const source =
    row ??
    unique(
      (portfolio?.positions ?? []).flatMap(
        ({ position, wallet, address: account }) =>
          addressKey(account) !== addressKey(holder)
            ? []
            : position.legs
                .filter(
                  (leg) =>
                    !!position.chain &&
                    leg.role === "held" &&
                    sameDeployment({
                      chain: position.chain ?? undefined,
                      address: leg.asset,
                    }),
                )
                .map((token) => ({ token, wallet })),
      ),
    );
  // The holding may have left the portfolio since the reply was saved.
  if (!source && !group?.symbol && !label && wallet)
    return {
      Icon: wallet.Icon,
      label: wallet.label || shortAddress(holder),
      owner: holder,
    };
  const token = source?.token;
  const ticker = token?.symbol || symbol;
  return {
    Icon,
    chain,
    label: token?.symbol || group?.symbol || label,
    owner: holder,
    wallet:
      wallet?.label ??
      (source ? walletTitle(source.wallet) : shortAddress(holder)),
    WalletIcon: wallet?.Icon,
    holding:
      token?.amount == null
        ? undefined
        : formatAmount(token.amount) +
          (/^\S{1,10}$/.test(ticker) ? " " + ticker : ""),
    usd: token?.usd == null ? undefined : formatUsd(token.usd),
    exact:
      token?.decimals != null && /^\d+$/.test(token.raw)
        ? formatUnits(BigInt(token.raw), token.decimals) + " " + ticker
        : undefined,
  };
}
