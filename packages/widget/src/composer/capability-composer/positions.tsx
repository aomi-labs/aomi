"use client";
import { type CapabilityHint, type PortfolioPosition } from "@aomi-labs/client";
import { StackIcon } from "@/icons/ui-icons";
import { ServiceMark } from "@/icons/service-mark";
import { traceIcon, type TracePackageIcon } from "@/thread/trace-icons";
import {
  formatUsd,
  addressKey,
  packageName,
  plural,
} from "@aomi-labs/client/trace";
import {
  groupDeployments,
  kindLabel,
  pickerPositions,
  pickerTokens,
  positionTitle,
  positionAmount,
  positionPlace,
  type PositionGroup,
  type PositionRow,
  type TokenGroup,
} from "@/portfolio/model";
import type { CapabilityMention, PickerGroup, PickerItem } from "./model";
import { tokenPickerItem } from "./tokens";
import { formatAmount } from "@/lib/format";

/**
 * A position's mark: the API's icon (a protocol's logo, or a vault share's
 * token), or a verified market asset with its service badge.
 */
export function positionMark(
  position: PortfolioPosition,
  packages?: readonly TracePackageIcon[],
) {
  const { location, icon } = position;
  if (location) {
    const symbol = position.legs[0]?.symbol ?? undefined;
    return function MarketMark({ className }: { className?: string }) {
      return (
        <ServiceMark
          location={location}
          icon={icon}
          symbol={symbol}
          className={className}
        />
      );
    };
  }
  const symbol = position.legs.find((leg) => leg.sign > 0)?.symbol;
  return traceIcon(position.icon ?? `package:${position.package}`, packages, {
    symbol: symbol ?? undefined,
  });
}

/** Show a market once. Only the original per-wallet keys go to the server. */
export function positionPickerItem(
  market: PositionGroup,
  names?: ReadonlyMap<string, string>,
): PickerItem {
  const { wallets, usd } = market;
  const { position } = wallets[0];
  const label = positionTitle(position, names);
  const pkg = position.location?.name ?? packageName(position.package, names);
  const network = positionPlace(position);
  return {
    key: "position:" + market.group,
    kind: "position",
    id: position.key,
    label,
    package: position.package,
    positionMembers: wallets.map((row) => row.position.key),
    description: [
      kindLabel(position.kind),
      ...(position.kind === "lending" ? [] : [pkg]),
      network,
      position.location
        ? positionAmount(position)
        : usd === null
          ? "–"
          : formatUsd(usd),
      ...(wallets.length > 1 ? [plural(wallets.length, "wallet")] : []),
    ].join(" · "),
    searchText: `${label} ${pkg} ${network}`,
    Icon: positionMark(position),
    position,
  };
}

/** A position key ends in its holder. */
const holder = (id: string) => addressKey(id.slice(id.lastIndexOf("/") + 1));

/** No wallet tag means the whole market. Explicit wallet tags narrow the pick. */
export function expandPositions(
  mentions: readonly CapabilityMention[],
): CapabilityMention[] {
  const addresses = new Set(
    mentions
      .flatMap((mention) => mention.walletAddresses ?? [])
      .map(addressKey),
  );
  return mentions.flatMap((mention) => {
    const members = mention.positionMembers;
    if (!members) return [mention];
    const picked = members.filter((id) => addresses.has(holder(id)));
    return (picked.length ? picked : members).map((id) => ({
      ...mention,
      id,
    }));
  });
}

/** A held token as a "$" row and tag: every deployment the person holds it
 * on, with what they hold ("0.52 ETH · $1,820.11"). */
export function heldTokenItem(group: TokenGroup): PickerItem {
  const item = tokenPickerItem({
    symbol: group.symbol,
    name: group.name ?? "",
    icon: group.icon,
    deployments: groupDeployments(group).map((entry) => {
      const split = entry.indexOf("/");
      return { chain: entry.slice(0, split), address: entry.slice(split + 1) };
    }),
  });
  const amount =
    group.amount === null
      ? null
      : `${formatAmount(group.amount)} ${group.symbol}`;
  const usd = group.usd === null ? null : formatUsd(group.usd);
  return {
    ...item,
    holdings: group.rows.map((row) => ({
      deployment: `${row.token.chain}/${row.token.address}`,
      wallet: row.address,
    })),
    holding: [amount, usd].filter(Boolean).join(" · ") || undefined,
  };
}

/**
 * The "$" picker's sections: the person's positions, then the tokens they
 * hold, then the registry's search rows (less those already held). A bare
 * "$" shows up to four of each held kind; a query filters all three.
 */
export function dollarPickerGroups({
  query,
  positions,
  tokens,
  registry,
  names,
}: {
  query: string;
  positions: readonly PositionRow[];
  tokens: readonly TokenGroup[];
  registry: readonly PickerItem[];
  names?: ReadonlyMap<string, string>;
}): PickerGroup[] {
  const own = pickerPositions(positions, query, names).map((market) =>
    positionPickerItem(market, names),
  );
  const held = pickerTokens(tokens, query).map(heldTokenItem);
  const heldAt = new Set(held.flatMap((item) => item.deployments ?? []));
  const rest = registry.filter(
    (item) => !(item.deployments ?? []).some((entry) => heldAt.has(entry)),
  );
  const groups: PickerGroup[] = [
    {
      kind: "position",
      label: "Positions",
      items: own,
    },
    {
      kind: "token",
      label: "Held tokens",
      items: held,
    },
    { kind: "token", label: "Tokens", items: rest },
  ];
  return groups.filter((group) => group.items.length > 0);
}

export function positionItemFromHint(
  hint: Pick<CapabilityHint, "id" | "label" | "package">,
): PickerItem {
  return {
    key: `position:${hint.id}`,
    kind: "position",
    id: hint.id,
    label: hint.label || "Position",
    package: hint.package,
    searchText: hint.label ?? "",
    Icon: hint.package ? traceIcon(`package:${hint.package}`) : StackIcon,
  };
}
