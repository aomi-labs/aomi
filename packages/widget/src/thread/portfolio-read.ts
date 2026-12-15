import {
  shortAddress,
  type Display,
  type DisplayChip,
} from "@aomi-labs/client";
import {
  DUST_USD,
  packageName,
  plural,
  walletOf,
  walletTitle,
  type PortfolioWalletInfo,
} from "@/portfolio/model";
import {
  asFiniteNumber,
  asRecord,
  asString,
  parseRecord,
} from "./tool-ui/types";

type Mark = { icon: string; symbol?: string };
type Holding = Mark & { usd: number | null };

function pile(noun: string, n: number, marks: Mark[]): DisplayChip {
  return {
    kind: "count",
    of: noun + "s",
    label: plural(n, noun),
    n,
    marks: marks.slice(0, 3),
  };
}

const walletIcon = (owner: PortfolioWalletInfo) =>
  owner.brand ? "wallet:" + owner.brand : "glyph:wallet";

function walletChip(owners: PortfolioWalletInfo[]): DisplayChip {
  const [first] = owners;
  if (owners.length === 1)
    return {
      kind: "wallet",
      icon: walletIcon(first),
      label: walletTitle(first),
      address: first.addresses[0],
    };
  return pile(
    "wallet",
    owners.length,
    owners.map((owner) => ({
      icon: walletIcon(owner),
      symbol: walletTitle(owner),
    })),
  );
}

// An omitted wallet scopes a running call to account wallets. Watch-only
// addresses belong to the Portfolio page and aren't part of this tool.
export function portfolioReadScope(
  display: Display | undefined,
  args: unknown,
  wallets: readonly PortfolioWalletInfo[] = [],
) {
  const input = parseRecord(args);
  if (!input || !display || display.chips.length) return display;
  const address = asString(input.wallet)?.trim();
  const owners = address
    ? [{ ...walletOf(address, wallets), addresses: [address] }]
    : wallets.filter((wallet) => wallet.controlled?.length);
  if (!owners.length) return display;
  return {
    ...display,
    title: { ...display.title, running: "Checking holdings" },
    chips: [walletChip(owners)],
  };
}

// A read is a historical snapshot. Only the names and artwork come from
// today's account. Never project its current balances into an older turn.
export function portfolioReadDisplay(
  display: Display,
  result: unknown,
  wallets: readonly PortfolioWalletInfo[] = [],
): Display {
  const reads = parseRecord(result)?.wallets;
  if (
    !Array.isArray(reads) ||
    !reads.length ||
    display.chips.some(
      (c) => c.kind !== "wallet" && !(c.kind === "count" && c.of === "wallets"),
    )
  )
    return display;
  const owners = new Map<string, PortfolioWalletInfo>();
  const tokens = new Map<string, Holding>();
  const positions = new Map<string, Holding>();
  const details: NonNullable<Display["details"]> = [];

  for (const read of reads) {
    const address = asString(read?.wallet);
    const valued = read?.tokens?.valued;
    if (!address || !Array.isArray(valued) || !Array.isArray(read.packages))
      return display;
    const owner = walletOf(address, wallets);
    owners.set(owner.id, { ...owner, addresses: [address] });
    if (reads.length > 1)
      details.push({
        label: shortAddress(address),
        chip: {
          kind: "wallet",
          label: owner.name ?? "Wallet",
          icon: walletIcon(owner),
          address,
        },
      });
    else details.push({ label: "Address", value: shortAddress(address) });

    for (const token of valued) {
      const group = asString(token?.group);
      if (!group) return display;
      const previous = tokens.get(group);
      const usd = asFiniteNumber(token.usd);
      const icon = asString(token.icon);
      tokens.set(group, {
        icon: icon?.startsWith("token:")
          ? icon
          : (previous?.icon ?? "token:generic"),
        symbol: asString(token.symbol) ?? previous?.symbol,
        usd:
          usd == null || previous?.usd === null
            ? null
            : (previous?.usd ?? 0) + usd,
      });
    }
    for (const pkg of read.packages) {
      const id = asString(pkg?.package);
      if (!id || !Array.isArray(pkg.positions)) return display;
      for (const position of pkg.positions) {
        const key = asString(position?.key);
        if (!key) return display;
        const usd = asFiniteNumber(position.usd) ?? null;
        // Keep debt and collateral positions even when their net is tiny.
        const legs = Array.isArray(position.legs) ? position.legs : [];
        if (
          usd != null &&
          Math.abs(usd) < DUST_USD &&
          !legs.some(
            (leg: unknown) =>
              Math.abs(asFiniteNumber(asRecord(leg)?.usd) ?? 0) >= DUST_USD,
          )
        )
          continue;
        positions.set(key, {
          icon: asString(position.icon)?.startsWith("token:")
            ? position.icon
            : "package:" + id,
          symbol: asString(pkg.name) || packageName(id),
          usd,
        });
      }
    }
  }

  const chips: DisplayChip[] = [];
  const single = display.chips.find((c) => c.kind === "wallet");
  if (single && reads.length === 1) chips.push(single);
  else chips.push(walletChip([...owners.values()]));

  for (const [noun, holdings] of [
    ["token", tokens],
    ["position", positions],
  ] as const) {
    const rows = [...holdings.values()]
      .filter(
        (row) =>
          row.usd === null ||
          Math.abs(row.usd) >= DUST_USD ||
          noun === "position",
      )
      .sort((a, b) => Math.abs(b.usd ?? 0) - Math.abs(a.usd ?? 0));
    if (!rows.length) continue;
    const marks = new Map<string, Mark>();
    for (const { icon, symbol } of rows) {
      const key = icon === "token:generic" ? icon + symbol : icon;
      if (!marks.has(key)) marks.set(key, { icon, symbol });
    }
    chips.push(pile(noun, rows.length, [...marks.values()]));
    const names = [...new Set(rows.map((r) => r.symbol).filter(Boolean))];
    if (names.length)
      details.push({
        label: noun === "token" ? "Tokens" : "Protocols",
        value:
          names.slice(0, 6).join(", ") +
          (names.length > 6 ? " +" + (names.length - 6) : ""),
      });
  }
  return {
    ...display,
    title: { ...display.title, done: "Checked holdings" },
    chips,
    details,
  };
}
