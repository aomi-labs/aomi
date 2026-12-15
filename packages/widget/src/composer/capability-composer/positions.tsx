"use client";
import type { CapabilityHint, PortfolioPosition } from "@aomi-labs/client";
import { StackIcon } from "@/icons/ui-icons";
import { traceIcon, type TracePackageIcon } from "@/thread/trace-icons";
import {
  addressKey,
  chainName,
  formatAmount,
  formatUsd,
  groupDeployments,
  kindLabel,
  packageName,
  pickerPositions,
  pickerTokens,
  positionTitle,
  plural,
  type PositionGroup,
  isControlled,
  type PositionRow,
  type TokenGroup,
} from "@/portfolio/model";
import type { CapabilityMention, PickerGroup, PickerItem } from "./model";
import { tokenPickerItem } from "./tokens";

/**
 * A position's mark: the API's icon (a protocol's logo, or a vault share's
 * token), else the package's logo. Never a token with a corner badge.
 */
export function positionMark(
  position: PortfolioPosition,
  packages?: readonly TracePackageIcon[],
) {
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
  const pkg = packageName(position.package, names);
  const members: CapabilityMention["positionMembers"] = wallets.map((row) => ({
    id: row.position.key,
    ownership: isControlled(row) ? "controlled" : "watched",
  }));
  const watched = members.every((member) => member.ownership === "watched");
  return {
    key: "position:" + market.group,
    kind: "position",
    id: position.key,
    label,
    package: position.package,
    ownership: watched
      ? "watched"
      : wallets.every(isControlled)
        ? "controlled"
        : undefined,
    positionMembers: members,
    description: [
      kindLabel(position.kind),
      ...(position.kind === "lending" ? [] : [pkg]),
      chainName(position.chain),
      usd === null ? "–" : formatUsd(usd),
      ...(wallets.length > 1 ? [plural(wallets.length, "wallet")] : []),
      ...(watched ? ["Watch only"] : []),
    ].join(" · "),
    searchText: `${label} ${pkg} ${chainName(position.chain)}`,
    Icon: positionMark(position),
    position,
  };
}

/** A position key ends in its holder, as checked by the server. */
export const holder = (id: string) =>
  addressKey(id.slice(id.lastIndexOf("/") + 1));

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
    const picked = members.filter((member) => addresses.has(holder(member.id)));
    return (picked.length ? picked : members).map((member) => ({
      ...mention,
      ...member,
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
      ownership: isControlled(row) ? "controlled" : "watched",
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
  taken,
}: {
  query: string;
  positions: readonly PositionRow[];
  tokens: readonly TokenGroup[];
  registry: readonly PickerItem[];
  names?: ReadonlyMap<string, string>;
  /** Keys already tagged in the draft. */
  taken: ReadonlySet<string>;
}): PickerGroup[] {
  const own = pickerPositions(positions, query, names)
    .map((market) => positionPickerItem(market, names))
    .filter((item) => !taken.has(item.key));
  const held = pickerTokens(tokens, query).map(heldTokenItem);
  const heldAt = new Set(held.flatMap((item) => item.deployments ?? []));
  const rest = registry.filter(
    (item) =>
      !taken.has(item.key) &&
      !(item.deployments ?? []).some((entry) => heldAt.has(entry)),
  );
  const groups: PickerGroup[] = [
    {
      kind: "position",
      label: own.some((item) => item.ownership !== "controlled")
        ? "Positions"
        : "Your positions",
      items: own,
    },
    {
      kind: "token",
      label: tokens.some((group) =>
        group.rows.some((row) => !isControlled(row)),
      )
        ? "Held tokens"
        : "Your tokens",
      items: held.filter((item) => !taken.has(item.key)),
    },
    { kind: "token", label: "Tokens", items: rest },
  ];
  return groups.filter((group) => group.items.length > 0);
}

/** Positions picked or asked about on this page: a sent message or a
 * restored draft shows their tag with its mark again. */
const remembered = new Map<string, PickerItem>();

export function rememberPosition(item: PickerItem): void {
  remembered.set(item.id, item);
}

export const knownPositionItems = (): PickerItem[] => [...remembered.values()];

export const knownPositionItem = (id: string) => remembered.get(id);

/** A sent message's position hint as a tag: the picked row when this page
 * has it, else its label with the generic mark. */
export function positionItemFromHint(
  hint: Pick<CapabilityHint, "id" | "label" | "ownership" | "package">,
): PickerItem {
  const known = remembered.get(hint.id);
  return {
    key: `position:${hint.id}`,
    kind: "position",
    id: hint.id,
    label: hint.label || known?.label || "Position",
    ownership: hint.ownership,
    package: hint.package ?? known?.package,
    searchText: hint.label ?? "",
    Icon: known?.Icon ?? StackIcon,
  };
}
