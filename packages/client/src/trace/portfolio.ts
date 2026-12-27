import { shortAddress } from "../short-address";
import type { Display, DisplayChip } from "./types";
/** One of the account's wallets as the page names it. A wallet with an EVM
 * and an SVM address is one wallet with two addresses. */
export type PortfolioWalletInfo = {
  id: string;
  /** The account's name for it; none for a watched address, which shows
   * its address instead. */
  name?: string;
  /** The wallet app for its mark ("MetaMask"); "Agent wallet" for an agent. */
  brand?: string;
  agent?: boolean;
  addresses: string[];
  /** Host wallet IDs in address order for a named read of one linked account. */
  walletIds?: readonly string[];
};

/** `aomi/morpho` → "Morpho" when the catalog has no name for it. */
export function packageName(
  id: string,
  names?: ReadonlyMap<string, string>,
): string {
  const named = names?.get(id);
  if (named) return named;
  const leaf = id.split("/").pop() ?? id;
  return leaf.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export const addressKey = (address: string) =>
  /^0x[0-9a-f]{40}$/i.test(address) ? address.toLowerCase() : address;

/** `1 wallet`, `2 wallets`; `words` when the plural is not just an s. */
export const plural = (count: number, word: string, words = `${word}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? word : words}`;

/** A wallet as one line names it: its name, else its short address. */
export const walletTitle = (wallet: PortfolioWalletInfo) =>
  wallet.name ?? shortAddress(wallet.addresses[0] ?? wallet.id);

export const DUST_USD = 0.01;

/** The wallet info an address belongs to; an address no wallet lists is
 * shown as itself (a watched address). */
export function walletOf(
  address: string,
  wallets: readonly PortfolioWalletInfo[],
): PortfolioWalletInfo {
  const key = addressKey(address);
  return (
    wallets.find((wallet) =>
      wallet.addresses.some((own) => addressKey(own) === key),
    ) ?? { id: `address:${address}`, addresses: [address] }
  );
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function asFiniteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

export function parseRecord(value: unknown) {
  if (typeof value !== "string") return asRecord(value);
  if (!value.trimStart().startsWith("{")) return null;
  try {
    return asRecord(JSON.parse(value));
  } catch {
    return null;
  }
}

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

// A filtered position list can carry the same wallets as an overview.
// Only overviews get the synthetic counts, including historical reads.
function overview(value: unknown) {
  const row = parseRecord(value);
  return row?.view == null || row.view === "overview" ? row : null;
}

// An omitted wallet scopes a running call to account wallets. Tracked
// addresses belong to the Portfolio page and aren't part of this tool.
export function portfolioReadScope(
  display: Display | undefined,
  args: unknown,
  wallets: readonly PortfolioWalletInfo[] = [],
) {
  const input = overview(args);
  if (!input || !display || display.chips.length) return display;
  const id = asString(input.wallet_id)?.trim();
  let address = asString(input.wallet)?.trim();
  if (id) {
    const named = wallets.find((wallet) => wallet.walletIds?.includes(id));
    if (!named?.walletIds) return display;
    address = named.addresses[named.walletIds.indexOf(id)];
    if (!address) return display;
  }
  const owners = address
    ? [{ ...walletOf(address, wallets), addresses: [address] }]
    : wallets.filter((wallet) => wallet.walletIds?.length);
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
  // Current hosts summarize the complete snapshot before a task preview
  // is clipped. Reunite linked addresses only with a complete attribution.
  if (
    display.title.source === "host" &&
    display.title.done === "Checked holdings"
  ) {
    const addresses =
      display.details?.flatMap(({ chip }) =>
        chip?.kind === "wallet" && chip.address ? [chip.address] : [],
      ) ?? [];
    const chips = display.chips.map((chip) => {
      if (
        chip.kind !== "count" ||
        chip.of !== "wallets" ||
        chip.n !== addresses.length
      )
        return chip;
      const owners = new Map<string, PortfolioWalletInfo>();
      for (const address of addresses) {
        const owner = walletOf(address, wallets);
        if (!wallets.includes(owner)) return chip;
        owners.set(owner.id, { ...owner, addresses: [address] });
      }
      return owners.size ? walletChip([...owners.values()]) : chip;
    });
    return { ...display, chips, details: undefined };
  }
  // Older direct calls can still be enriched from their full result.
  const reads = overview(result)?.wallets;
  if (
    !Array.isArray(reads) ||
    !reads.length ||
    display.chips.some(
      (c) =>
        c.kind !== "wallet" &&
        !(c.kind === "count" && c.of === "wallets") &&
        !(
          c.kind === "text" &&
          c.icon === "glyph:coins" &&
          display.icon === "glyph:wallet"
        ),
    )
  )
    return display;
  const owners = new Map<string, PortfolioWalletInfo>();
  const tokens = new Map<string, Holding>();
  const positions = new Map<string, Holding>();

  for (const read of reads) {
    const address = asString(read?.wallet);
    const valued = read?.tokens?.valued;
    if (!address || !Array.isArray(valued) || !Array.isArray(read.packages))
      return display;
    const owner = walletOf(address, wallets);
    owners.set(owner.id, { ...owner, addresses: [address] });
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
  }
  return {
    ...display,
    title: { ...display.title, done: "Checked holdings" },
    chips,
    details: undefined,
  };
}
