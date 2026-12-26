import {
  type PortfolioWalletInfo,
  packageName,
  addressKey,
  plural,
  DUST_USD,
  walletOf,
  shownAmount,
  formatUsd,
} from "@aomi-labs/client/trace";
import {
  type AomiServiceLocation,
  type PortfolioService,
  type PortfolioServiceAccount,
  type PortfolioChain,
  type PortfolioKind,
  type PortfolioLeg,
  type PortfolioPosition,
  type PortfolioPrice,
  type PortfolioRange,
  type PortfolioResponse,
  type PortfolioToken,
  type PortfolioTokenChoice,
  type PortfolioWallet,
  tokenChainLabel,
} from "@aomi-labs/client";

/**
 * The Portfolio page's view of `GET /v1/portfolio`: every wallet's tokens and
 * positions joined with the account's names for those wallets, filtered by
 * the page's wallet and chain pickers, totalled the way the API totals.
 */

/** A balance or position can be shown before every chain has answered. */
export function hasHoldings(data: PortfolioResponse): boolean {
  return data.wallets.some(
    (wallet) =>
      wallet.tokens.valued.length > 0 ||
      wallet.services?.some((service) => service.accounts.length > 0) ||
      wallet.packages.some((pkg) => pkg.positions.length > 0),
  );
}

export type KindMeta = {
  label: string;
  /** What the kind's buttons do, after "Ask Aomi". */
  verbs: readonly Verb[];
};

export type Verb = "Withdraw" | "Repay" | "Claim" | "Claim fees" | "Exit";

/** The nine kinds: a label and the kind's own buttons. */
export const KINDS: Record<PortfolioKind, KindMeta> = {
  receipt: { label: "Receipt", verbs: ["Withdraw"] },
  vault: { label: "Vault", verbs: ["Withdraw"] },
  "pool-share": { label: "Pool", verbs: ["Withdraw"] },
  concentrated: { label: "Range", verbs: ["Withdraw", "Claim fees"] },
  lending: { label: "Lending", verbs: ["Withdraw", "Repay"] },
  staked: { label: "Staked", verbs: ["Withdraw"] },
  claim: { label: "Claim", verbs: ["Claim"] },
  perp: { label: "Perp", verbs: ["Exit"] },
  contingent: { label: "Contingent", verbs: ["Claim"] },
};

const knownKind = (kind: string): kind is PortfolioKind => kind in KINDS;

export const kindLabel = (kind: string) =>
  knownKind(kind) ? KINDS[kind].label : "Position";

/** A quantity by the widget's amount rule: four significant digits. */
const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";

export function formatAmount(amount: number): string {
  if (!Number.isFinite(amount)) return "?";
  // A spam token's absurd supply ("3.5e+70") stays short: 3.51 × 10⁷⁰.
  if (Math.abs(amount) >= 1e15) {
    const [mantissa, exponent] = amount.toExponential(2).split("e");
    const power = [...String(Number(exponent))]
      .map((digit) => SUPERSCRIPT[Number(digit)])
      .join("");
    return `${mantissa} × 10${power}`;
  }
  const fixed = Math.abs(amount).toFixed(12);
  return `${amount < 0 ? "-" : ""}${shownAmount(fixed)}`;
}

/** Leave more precision for fees and receipt conversions in the open sheet. */
export function detailAmount(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) >= 1e15)
    return formatAmount(value);
  return value.toLocaleString("en-US", {
    maximumSignificantDigits: 8,
    notation: value && Math.abs(value) < 1e-8 ? "scientific" : "standard",
  });
}

/** Freshness window for stored portfolio reads and position scenarios. */
export const FRESH_ENOUGH_MS = 60_000;

/** "just now", "2 min ago", "3 h ago", "2 days ago" from Unix seconds. */
export function ago(unixSeconds: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round(now / 1000 - unixSeconds));
  if (seconds < 45) return "just now";
  if (seconds < 3_600)
    return `${Math.max(1, Math.round(seconds / 60))} min ago`;
  if (seconds < 86_400) return `${Math.round(seconds / 3_600)} h ago`;
  const days = Math.round(seconds / 86_400);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

export const shortKey = (value: string) =>
  value.length > 13 ? `${value.slice(0, 6)}…${value.slice(-4)}` : value;

export const changeTone = (percent: number): Tone =>
  Math.abs(percent) < 0.005 ? "neutral" : percent > 0 ? "success" : "danger";

/** A price as shown: cents from $1, more digits below. */
export function formatPrice(usd: number): string {
  if (usd >= 1) return formatUsd(usd);
  if (usd >= 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toPrecision(3)}`;
}

/** A position with the wallet that holds it. */
export type PositionRow = {
  chainRead?: PortfolioChain;
  position: PortfolioPosition;
  accountLabel?: string;
  wallet: PortfolioWalletInfo;
  address: string;
};

/** A token balance with the wallet that holds it. */
export type TokenRow = {
  choice?: PortfolioTokenChoice;
  token: PortfolioToken;
  wallet: PortfolioWalletInfo;
  address: string;
};

/** Keep separately tracked addresses out of account-wide action shortcuts. */
export const isAccountHolding = ({ wallet }: Pick<PositionRow, "wallet">) =>
  !!wallet.walletIds?.length;

export function oldest(
  times: readonly (number | null | undefined)[],
): number | null {
  let first: number | null = null;
  for (const time of times) {
    if (time && time > 0 && (!first || time < first)) first = time;
  }
  return first;
}

export const legSymbol = (leg: PortfolioLeg) =>
  leg.symbol || shortKey(leg.asset);

// Perps track the market, even when the venue uses a bridged token as its index.
// Match the mint, never rewrite a wallet balance or an unrelated token's ticker.
const perpMarkets = new Map([
  ["So11111111111111111111111111111111111111112", "SOL"],
  ["7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", "ETH"],
  ["3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", "BTC"],
]);

export function positionSource(source: string) {
  return source === "api"
    ? "Protocol API"
    : source === "chain"
      ? "Read on chain"
      : "Unknown source";
}

/** An opaque filter value. It is never passed to a chain API. */
export const serviceKey = (location: AomiServiceLocation) =>
  `service:${location.package}@${location.network}`;

export function positionNetwork(position: PortfolioPosition) {
  return position.location
    ? serviceKey(position.location)
    : (position.chain ?? "");
}

export const networkLabel = (network: string) =>
  network.charAt(0).toUpperCase() + network.slice(1);

export const positionPlace = (position: PortfolioPosition) =>
  position.location
    ? networkLabel(position.location.network)
    : tokenChainLabel(position.chain ?? "");

export function perpMarket(position: PortfolioPosition) {
  if (position.kind !== "perp") return null;
  const leg = position.legs.find(
    (l) => l.role === "long" || l.role === "short",
  );
  if (!leg) return null;
  const quote = position.perp;
  const leverage =
    quote && quote.collateral_usd > 0
      ? Number((quote.size_usd / quote.collateral_usd).toFixed(2))
      : null;
  return {
    leg,
    symbol: position.location
      ? legSymbol(leg)
      : (perpMarkets.get(leg.asset) ?? legSymbol(leg)),
    side: leg.role,
    amount: leg.amount,
    location: position.location,
    leverage,
  };
}

export const activeLeg = (position: PortfolioPosition, leg: PortfolioLeg) =>
  leg.raw !== "0" &&
  (!!position.location ||
    leg.sign !== 0 ||
    leg.role === "long" ||
    leg.role === "short");

/** The legs counted in a position's value, fees included. */
export const valueLegs = (position: PortfolioPosition) =>
  position.legs.filter((leg) => leg.sign !== 0);

/** What the wallet holds to have the position ("aEthWETH", "NFT #1419047"). */
export function heldAs(position: PortfolioPosition): string | null {
  const held = position.legs.filter((leg) => leg.role === "held");
  if (held.length > 0) return held.map(legSymbol).join(", ");
  if (!position.id) return null;
  return /^\d+$/.test(position.id) ? `#${position.id}` : shortKey(position.id);
}

function distinctSymbols(legs: readonly PortfolioLeg[]): string[] {
  return [...new Set(legs.map(legSymbol))];
}

/**
 * The position's title: the API's display name ("Aave V3 Pool"); without
 * one it is built from the legs: a lending account is its package, a range
 * its pair and NFT id, others their assets. The chain is never in it: tiles,
 * rows and the sheet show it beside the wallet.
 */
export function positionTitle(
  position: PortfolioPosition,
  names?: ReadonlyMap<string, string>,
): string {
  const market = perpMarket(position);
  if (market && (position.perp || !position.name))
    return `${market.symbol} ${market.side}`;
  if (position.name) return position.name;
  const assets = distinctSymbols(
    position.legs.filter((leg) =>
      ["underlying", "supplied", "collateral", "staked", "claimable"].includes(
        leg.role,
      ),
    ),
  );
  switch (position.kind) {
    case "lending":
      return packageName(position.package, names);
    case "concentrated": {
      const id = heldAs(position);
      return [assets.join(" / "), id].filter(Boolean).join(" ");
    }
    case "perp":
      return packageName(position.package, names);
    case "receipt":
    case "vault":
      return heldAs(position) ?? assets.join(" / ");
    case "claim":
      return `${assets.join(" / ")} to claim`;
    default:
      return assets.join(" / ") || packageName(position.package, names);
  }
}

/** The leg's label on a row ("Supplied", "In the vault", "Ready"). */
export function legLabel(
  kind: string,
  leg: PortfolioLeg,
  includeRequest = true,
): string {
  switch (leg.role) {
    case "supplied":
      return "Supplied";
    case "borrowed":
      return "Borrowed";
    case "collateral":
      return "Collateral";
    case "fees":
      return "Claimable";
    case "reward":
      return "Reward";
    case "claimable":
      return includeRequest && leg.request
        ? `Ready · Request ${leg.request}`
        : "Ready";
    case "staked":
      return "Staked";
    case "long":
      return "Long";
    case "short":
      return "Short";
    case "outcome":
      return "Outcome";
    case "underlying":
      if (kind === "vault") return "In the vault";
      if (kind === "receipt") return "Staked";
      if (kind === "claim")
        return includeRequest && leg.request
          ? `Waiting · Request ${leg.request}`
          : "Waiting";
      return "In the pool";
    default:
      return leg.role.charAt(0).toUpperCase() + leg.role.slice(1);
  }
}

export type Tone = "neutral" | "success" | "warning" | "danger";

/** A health factor's tone: liquidation is below 1. */
export const healthTone = (factor: number): Tone =>
  factor < 1.1 ? "danger" : factor < 1.5 ? "warning" : "success";

export function rangeState(
  range: PortfolioRange,
): { text: string; tone: Tone } | null {
  const { lower, upper, current, bin_step_bps, liquidity } = range;
  if (liquidity === "0") return { text: "No liquidity", tone: "neutral" };
  if (current == null) return null;
  if (current < lower) return { text: "Below range", tone: "warning" };
  if (bin_step_bps ? current > upper : current >= upper)
    return { text: "Above range", tone: "warning" };
  return { text: "In range", tone: "success" };
}

/**
 * The state beside a position's value: a lending account's health factor
 * where the protocol reports one, else its debt over supply (never a health
 * number when it owes nothing), a claim's ready count, or "Not priced" when
 * a leg has no price.
 */
export function positionState(
  position: PortfolioPosition,
): { text: string; tone: Tone } | null {
  if (position.usd === null && !position.location)
    return {
      text: missingDebtPrice(position) ? "Debt unpriced" : "Not priced",
      tone: "warning",
    };
  if (position.kind === "lending") {
    const health = position.health;
    if (health && !health.debt) return { text: "No debt", tone: "neutral" };
    if (health?.factor != null)
      return {
        text: `Health ${health.factor.toFixed(2)}`,
        tone: healthTone(health.factor),
      };
    if (health?.debt_to_supply != null) {
      const ratio = health.debt_to_supply;
      return {
        text: `Debt ${Math.round(ratio * 100)}% of supply`,
        tone: "neutral",
      };
    }
  }
  if (position.kind === "concentrated" && position.range)
    return rangeState(position.range);
  if (position.kind === "perp" && position.perp) {
    const { size_usd, collateral_usd } = position.perp;
    if (collateral_usd > 0)
      return {
        text: `${(size_usd / collateral_usd).toFixed(2)}× leverage`,
        tone: "neutral",
      };
  }
  if (position.kind === "claim") {
    const ready = position.legs.filter(
      (leg) => (leg.state ?? (leg.role === "claimable" && "ready")) === "ready",
    );
    const waiting = position.legs.filter(
      (leg) =>
        (leg.state ?? (leg.role === "underlying" && "waiting")) === "waiting",
    );
    if (ready.length > 0 && waiting.length > 0)
      return {
        text: `${ready.length} of ${ready.length + waiting.length} ready`,
        tone: "success",
      };
    if (ready.length > 0) return { text: "Ready", tone: "success" };
    if (waiting.length > 0) return { text: "Waiting", tone: "neutral" };
  }
  return null;
}

const missingDebtPrice = (position: PortfolioPosition) =>
  position.legs.some(
    (leg) => leg.sign < 0 && leg.raw !== "0" && leg.usd === null,
  );

export function positionAmount(position: PortfolioPosition) {
  if (position.location) {
    if (position.perp)
      return formatUsd(position.perp.collateral_usd) + " margin";
    const [leg] = position.legs;
    if (position.legs.length === 1 && leg?.amount != null)
      return formatAmount(leg.amount) + " " + legSymbol(leg);
  }
  return position.usd === null ? "–" : formatUsd(position.usd);
}

/** A leg that can be claimed now: a reward, fees, or a claim marked ready
 * (a claimable leg without a state is ready, as `positionState` reads it). */
const isClaimable = (leg: PortfolioLeg) =>
  leg.role === "reward" ||
  leg.role === "fees" ||
  (leg.role === "claimable" && (leg.state ?? "ready") === "ready");

// Count each valued leg once. Pool fees belong to claims, not LP principal.
function category(kind: string, leg: PortfolioLeg) {
  if (isClaimable(leg)) return "claimable";
  if (leg.role === "borrowed") return "borrowed";
  if (leg.state === "waiting" || kind === "claim") return "pending";
  if (leg.role === "staked") return "staked";
  switch (kind) {
    case "concentrated":
    case "pool-share":
      return "in pools";
    case "receipt":
    case "staked":
      return "staked";
    case "perp":
      return "in perps";
    case "contingent":
      return "in outcomes";
    default:
      return "deposited";
  }
}

export type PositionBreakdown = Map<
  ReturnType<typeof category>,
  { usd: number; partial: boolean }
>;

export function addPosition(
  totals: PositionBreakdown,
  position: PortfolioPosition,
) {
  if (position.kind === "perp" && position.perp && position.usd !== null) {
    const equity = position.usd;
    const total = totals.get("in perps") ?? { usd: 0, partial: false };
    total.usd += equity;
    totals.set("in perps", total);
    // An open trade can have very little equity near liquidation.
    return {
      assets: Math.max(equity, 0),
      debt: Math.max(-equity, 0),
      dust: false,
      quotedAt: position.updated_at,
    };
  }
  // Exclude deposit receipts from the total to avoid counting the same assets twice.
  let assets = 0,
    debt = 0;
  let dust = position.usd !== null;
  let quotedAt: number | null = null;
  for (const leg of position.legs) {
    if (!leg.sign) continue;
    quotedAt = oldest([quotedAt, leg.price?.observed_at]);
    if (leg.usd !== null) {
      if (Math.abs(leg.usd) >= DUST_USD) dust = false;
      if (leg.sign < 0) debt += leg.usd;
      else assets += leg.usd;
    }
    if (leg.raw === "0") continue;
    const label = category(position.kind, leg);
    const total = totals.get(label) ?? { usd: 0, partial: false };
    if (leg.usd === null) total.partial = true;
    else total.usd += leg.usd;
    totals.set(label, total);
  }
  return { assets, debt, dust, quotedAt };
}

/** The value a position shows: its net, or the priced part when a leg has
 * no price (then `positionState` says "Not priced"). */
export const positionValue = (position: PortfolioPosition) =>
  position.usd ?? position.known_usd;

/** The kind's buttons for this position: Repay only with debt, Claim fees
 * only with fees, Claim only when something is ready. */
export function positionVerbs(position: PortfolioPosition): Verb[] {
  const verbs = knownKind(position.kind) ? KINDS[position.kind].verbs : [];
  return verbs.filter((verb) => {
    if (verb === "Repay")
      return position.legs.some(
        (leg) => leg.role === "borrowed" && leg.raw !== "0",
      );
    if (verb === "Claim fees")
      return position.legs.some((leg) => leg.role === "fees");
    if (verb === "Claim" && position.kind === "claim")
      return position.legs.some((leg) => leg.role === "claimable");
    return true;
  });
}

/** The request a button writes before the position's tag ("Withdraw WETH
 * from"); the person finishes it and sends. */
export function verbPhrase(
  verb: Verb,
  position: Pick<PortfolioPosition, "kind" | "legs">,
): string {
  const only = (roles: string[]) => {
    const legs = position.legs.filter(
      (leg) => roles.includes(leg.role) && leg.raw !== "0",
    );
    return distinctSymbols(legs).length === 1 ? legs[0] : undefined;
  };
  switch (verb) {
    case "Withdraw": {
      const leg =
        position.kind === "concentrated" || position.kind === "pool-share"
          ? undefined
          : only(["supplied", "collateral", "underlying", "staked"]);
      return leg ? `Withdraw ${legSymbol(leg)} from` : "Withdraw from";
    }
    case "Repay": {
      const leg = only(["borrowed"]);
      return leg ? `Repay ${legSymbol(leg)} on` : "Repay on";
    }
    case "Claim": {
      const leg = only(["claimable", "reward"]);
      return leg ? `Claim ${legSymbol(leg)} from` : "Claim from";
    }
    case "Claim fees":
      return "Claim fees from";
    case "Exit":
      return "Exit";
  }
}

export type PortfolioFilter = {
  /** A wallet id, or "all". */
  wallet: string;
  /** A CAIP-2 chain, a service filter value, or "all". */
  chain: string;
};

export type ChainCoverage = PortfolioChain & { wallet: PortfolioWalletInfo };

/** What one place (a chain, a wallet) holds of an asset. */
export type Holding = {
  /** Null when a balance there has no decimals. */
  amount: number | null;
  usd: number | null;
};

export type ChainHolding = Holding & { chain: string };

export type ServiceRow = Pick<TokenRow, "wallet" | "address"> & {
  location: AomiServiceLocation;
  account: PortfolioServiceAccount;
  token: Pick<
    PortfolioToken,
    "symbol" | "name" | "amount" | "usd" | "group" | "icon" | "updated_at"
  >;
  available: string | null;
};

export type ServiceAccountRow = Pick<TokenRow, "wallet" | "address"> & {
  location: AomiServiceLocation;
  account: PortfolioServiceAccount;
  coverage: PortfolioService["coverage"];
};

/** A ticker alone never joins a service asset to a verified token.
 * Test balances are separate even when their icon matches a live asset. */
export function serviceGroup(
  location: AomiServiceLocation,
  asset: string | null,
  id: string,
) {
  if (!asset) return serviceKey(location) + "/" + id;
  return location.network === "mainnet"
    ? asset
    : location.network + ":" + asset;
}

export type WalletHolding = Holding & {
  wallet: PortfolioWalletInfo;
  /** The wallet's address holding the most of it. */
  address: string;
};

/**
 * One asset across chains and wallets, joined by the API's `group` (never by
 * symbol: WETH stays apart from ETH). Positions never join: each is one
 * wallet on one chain.
 */
export type TokenGroup = {
  group: string;
  symbol: string;
  name: string | null;
  icon: string | null;
  /** Null when a balance has no decimals. */
  amount: number | null;
  /** Null when a balance has no price. */
  usd: number | null;
  /** The largest balance's price. */
  price: PortfolioPrice | null;
  /** Every balance, largest first, dust included. */
  rows: TokenRow[];
  /** Read-only balances are never exposed as chain deployments. */
  serviceRows: ServiceRow[];
  /** Where it is held, largest first; balances under a cent are left out. */
  chains: ChainHolding[];
  wallets: WalletHolding[];
  /** Balances under a cent: in the total, not listed. */
  dust: number;
};

/** The group a token joins; a read without one joins nothing. */
const groupOf = (token: PortfolioToken) =>
  token.group || `${token.chain}/${token.address}`;

const addAmount = (a: number | null, b: number | null) =>
  a === null || b === null ? null : a + b;

/** A market is a display group. Its members retain the exact position keys used by chat. */
export type PositionGroup = {
  group: string;
  wallets: [PositionRow, ...PositionRow[]];
  usd: number | null;
  legs: PortfolioLeg[];
};

function marketKey({ position: p }: PositionRow) {
  // Requests, NFTs and trades are individual positions even at the same contract.
  if (
    !p.contract ||
    !["lending", "vault", "pool-share", "receipt", "staked"].includes(p.kind)
  )
    return p.key;
  return JSON.stringify([
    p.package,
    p.part,
    p.reader,
    p.kind,
    p.chain,
    addressKey(p.contract),
    p.id,
  ]);
}

/** Sum only identical assets on this market, keeping debt separate from supply. */
function marketLegs(wallets: PositionGroup["wallets"]) {
  if (wallets.length === 1) return wallets[0].position.legs;
  const legs = new Map<string, PortfolioLeg>();
  for (const { position } of wallets) {
    for (const leg of position.legs) {
      if (leg.raw === "0") continue;
      const key = JSON.stringify([
        leg.role,
        leg.sign,
        addressKey(leg.asset),
        leg.decimals,
        leg.request,
        leg.state,
      ]);
      const prev = legs.get(key);
      if (!prev) legs.set(key, { ...leg });
      else {
        prev.raw = (BigInt(prev.raw) + BigInt(leg.raw)).toString();
        prev.amount = addAmount(prev.amount, leg.amount);
        prev.usd = addAmount(prev.usd, leg.usd);
      }
    }
  }
  return [...legs.values()].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0));
}

export function positionGroups(rows: readonly PositionRow[]): PositionGroup[] {
  const markets = new Map<string, PositionGroup["wallets"]>();
  for (const row of rows) {
    const key = marketKey(row);
    const members = markets.get(key);
    if (members) members.push(row);
    else markets.set(key, [row]);
  }
  return [...markets]
    .map(([group, wallets]) => ({
      group,
      wallets,
      usd: wallets.reduce<number | null>(
        (sum, row) => addAmount(sum, row.position.usd),
        0,
      ),
      legs: marketLegs(wallets),
    }))
    .sort((a, b) =>
      a.usd === null || b.usd === null
        ? Number(a.usd === null) - Number(b.usd === null)
        : b.usd - a.usd,
    );
}

export function positionTotals(rows: PositionRow[]) {
  let supplied: number | null = 0,
    borrowed: number | null = 0,
    claimable: number | null = 0;
  for (const { position } of rows) {
    for (const leg of position.legs) {
      if (leg.raw === "0") continue;
      if (
        leg.role === "supplied" ||
        (position.kind === "lending" && leg.role === "collateral")
      )
        supplied = addAmount(supplied, leg.usd);
      else if (leg.role === "borrowed") borrowed = addAmount(borrowed, leg.usd);
      else if (isClaimable(leg)) claimable = addAmount(claimable, leg.usd);
    }
  }
  return { supplied, borrowed, claimable };
}

function holdings<
  T extends Holding,
  R extends TokenRow | ServiceRow = TokenRow,
>(
  rows: readonly R[],
  key: (row: R) => string,
  make: (row: R) => Omit<T, keyof Holding>,
): T[] {
  const by = new Map<string, T>();
  for (const row of rows) {
    const id = key(row);
    const held = by.get(id);
    if (held) {
      held.amount = addAmount(held.amount, row.token.amount);
      held.usd = addAmount(held.usd, row.token.usd);
    } else
      by.set(id, {
        ...make(row),
        amount: row.token.amount,
        usd: row.token.usd,
      } as T);
  }
  return [...by.values()].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0));
}

/** Valued balances joined into one group per asset, largest first, an
 * unpriced group last. */
export function tokenGroups(
  rows: readonly TokenRow[],
  services: readonly ServiceRow[] = [],
): TokenGroup[] {
  const by = new Map<string, (TokenRow | ServiceRow)[]>();
  for (const row of [...rows, ...services]) {
    const id = "location" in row ? row.token.group : groupOf(row.token);
    const group = by.get(id);
    if (group) group.push(row);
    else by.set(id, [row]);
  }
  const groups = [...by].map(([group, own]): TokenGroup => {
    const sorted = [...own].sort(
      (a, b) => (b.token.usd ?? 0) - (a.token.usd ?? 0),
    );
    const listed = sorted.filter(
      ({ token }) => token.usd === null || token.usd >= DUST_USD,
    );
    const shown = listed.length ? listed : sorted;
    const deployments = sorted.filter(
      (row): row is TokenRow => !("location" in row),
    );
    const serviceRows = sorted.filter(
      (row): row is ServiceRow => "location" in row,
    );
    const first = (pick: (token: ServiceRow["token"]) => string | null) =>
      sorted.map(({ token }) => pick(token)).find(Boolean) ?? null;
    const priced = sorted.every(({ token }) => token.usd !== null);
    return {
      group,
      symbol: first((token) => token.symbol) ?? "?",
      name: first((token) => token.name),
      icon: first((token) => token.icon),
      amount: sorted.reduce<number | null>(
        (sum, { token }) => addAmount(sum, token.amount),
        0,
      ),
      usd: priced
        ? sorted.reduce((sum, { token }) => sum + (token.usd ?? 0), 0)
        : null,
      price: deployments.find(({ token }) => token.price)?.token.price ?? null,
      rows: deployments,
      serviceRows,
      chains: holdings<ChainHolding>(
        shown.filter((row): row is TokenRow => !("location" in row)),
        ({ token }) => token.chain,
        ({ token }) => ({ chain: token.chain }),
      ),
      wallets: holdings<WalletHolding, TokenRow | ServiceRow>(
        shown,
        ({ wallet }) => wallet.id,
        ({ wallet, address }) => ({ wallet, address }),
      ),
      dust: sorted.length - shown.length,
    };
  });
  return groups.sort((a, b) =>
    a.usd === null || b.usd === null
      ? Number(a.usd === null) - Number(b.usd === null)
      : b.usd - a.usd,
  );
}

/** A group's deployments as the composer tags a token: `<chain>/<address>`. */
export const groupDeployments = (group: TokenGroup) => [
  ...new Set(group.rows.map(({ token }) => deploymentKey(token))),
];

export type PortfolioView = {
  observations: {
    address: string;
    wallet: PortfolioWalletInfo;
    observation: NonNullable<PortfolioWallet["observation"]>;
  }[];
  /** Valued tokens, one group per asset. */
  tokens: TokenGroup[];
  positions: PositionRow[];
  /** Valued tokens plus every priced position leg that adds. */
  assets: number;
  debt: number;
  /** The API's totals: valued tokens plus fully priced positions. */
  net: number;
  accounts: ServiceAccountRow[];
  failedServices: AomiServiceLocation[];
  serviceTotal: number;
  hasPricedToken: boolean;
  hasPricedPosition: boolean;
  tokensTotal: number;
  positionsTotal: number;
  unpriced: number;
  unpricedDebt: number;
  quotedAt: number | null;
  /** Token groups and positions worth under a cent: counted, not listed. */
  dust: number;
  /** The dust itself, for the Hidden tokens sheet. */
  dustTokens: TokenGroup[];
  dustPositions: PositionRow[];
  /** Priced legs by category, including dust and partially priced positions. */
  breakdown: PositionBreakdown;
  chains: ChainCoverage[];
  /** Oldest successful balance observation, independent of position reads. */
  balancesAt: number | null;
  updatedAt: number | null;
};

const byValue = (a: number, b: number) => b - a;

export function portfolioView(
  response: PortfolioResponse,
  wallets: readonly PortfolioWalletInfo[],
  filter: PortfolioFilter,
): PortfolioView {
  const view: PortfolioView = {
    observations: [],
    tokens: [],
    positions: [],
    assets: 0,
    debt: 0,
    net: 0,
    accounts: [],
    failedServices: [],
    serviceTotal: 0,
    hasPricedToken: false,
    hasPricedPosition: false,
    tokensTotal: 0,
    positionsTotal: 0,
    unpriced: 0,
    unpricedDebt: 0,
    quotedAt: null,
    dust: 0,
    dustTokens: [],
    dustPositions: [],
    breakdown: new Map(),
    chains: [],
    balancesAt: null,
    updatedAt: null,
  };
  const inChain = (chain: string) =>
    filter.chain === "all" || chain === filter.chain;
  const valued: TokenRow[] = [];
  const balances: ServiceRow[] = [];
  for (const read of response.wallets) {
    const wallet = walletOf(read.wallet, wallets);
    if (filter.wallet !== "all" && wallet.id !== filter.wallet) continue;
    const row = { wallet, address: read.wallet };
    if (read.observation)
      view.observations.push({ ...row, observation: read.observation });
    const readBalances = new Set<string>();
    for (const chain of read.chains) {
      if (!inChain(chain.chain)) continue;
      if (
        chain.updated_at > 0 &&
        (chain.coverage === "full" ||
          (chain.coverage === "partial" && chain.balances_only))
      ) {
        readBalances.add(chain.chain);
        view.balancesAt = oldest([view.balancesAt, chain.updated_at]);
      }
      view.chains.push({ ...chain, wallet });
      view.updatedAt = oldest([view.updatedAt, chain.updated_at]);
    }
    for (const token of read.tokens.valued) {
      if (!inChain(token.chain)) continue;
      if (readBalances.has(token.chain))
        view.balancesAt = oldest([view.balancesAt, token.updated_at]);
      view.updatedAt = oldest([view.updatedAt, token.updated_at]);
      view.quotedAt = oldest([view.quotedAt, token.price?.observed_at]);
      if (token.usd !== null) {
        view.hasPricedToken = true;
        view.tokensTotal += token.usd;
      }
      valued.push({ token, ...row });
    }
    for (const service of read.services ?? []) {
      const { location, coverage, updated_at } = service;
      if (!inChain(serviceKey(location))) continue;
      if (coverage === "failed") view.failedServices.push(location);
      if (service.accounts.length) {
        if (coverage === "full")
          view.balancesAt = oldest([view.balancesAt, updated_at]);
        view.updatedAt = oldest([view.updatedAt, updated_at]);
      }
      for (const account of service.accounts) {
        view.accounts.push({ ...row, account, location, coverage });
        if (location.network === "mainnet") {
          view.serviceTotal += account.usd ?? 0;
          view.assets += Math.max(account.usd ?? 0, 0);
          view.debt += Math.max(-(account.usd ?? 0), 0);
          view.unpriced += Math.max(
            account.unpriced,
            Number(account.usd === null),
          );
        }
        for (const h of account.holdings) {
          balances.push({
            ...row,
            location,
            account,
            available: h.available,
            token: {
              symbol: h.symbol,
              name: null,
              updated_at,
              group: serviceGroup(location, h.asset, h.id),
              icon: h.icon ?? null,
              amount: Number(h.amount),
              usd: null,
            },
          });
        }
      }
    }
    for (const group of read.packages)
      for (const position of group.positions) {
        if (!inChain(positionNetwork(position))) continue;
        view.updatedAt = oldest([view.updatedAt, position.updated_at]);
        const summary = addPosition(view.breakdown, position);
        view.quotedAt = oldest([view.quotedAt, summary.quotedAt]);
        const list = summary.dust ? view.dustPositions : view.positions;
        const accountLabel = position.location
          ? read.services
              ?.find(
                (service) =>
                  serviceKey(service.location) === positionNetwork(position),
              )
              ?.accounts.find((account) => account.id === position.account)
              ?.label
          : null;
        list.push({
          position,
          ...row,
          accountLabel: accountLabel ?? undefined,
          chainRead: read.chains.find(
            (chain) => chain.chain === position.chain,
          ),
        });
        if (position.location) continue;
        if (position.usd === null) {
          view.unpriced += 1;
          if (missingDebtPrice(position)) view.unpricedDebt += 1;
          continue;
        }
        view.hasPricedPosition = true;
        view.positionsTotal += position.usd;
        view.assets += summary.assets;
        view.debt += summary.debt;
      }
  }
  // Dust and "not priced" count per asset, after the join.
  for (const group of tokenGroups(valued, balances)) {
    if (group.rows.some(({ token }) => token.usd == null)) view.unpriced += 1;
    if (group.usd !== null && group.usd < DUST_USD) view.dustTokens.push(group);
    else view.tokens.push(group);
  }
  view.dust = view.dustTokens.length + view.dustPositions.length;
  view.positions.sort((a, b) =>
    byValue(positionValue(a.position), positionValue(b.position)),
  );
  view.assets += view.tokensTotal;
  view.net = view.tokensTotal + view.positionsTotal + view.serviceTotal;
  return view;
}

/** Cards expand by section. The ledger has one value-ordered list. */
export const FIRST_SHOWN = {
  cards: { tokens: 6, positions: 3 },
  ledger: 15,
} as const;

/** What "Show N more" hides: the items after the first `first`, and their
 * value. The list keeps its value order. */
export function shownSplit<T>(
  items: readonly T[],
  first: number,
  usd: (item: T) => number | null,
): { first: T[]; rest: T[]; usd: number | null } {
  const rest = items.slice(first);
  let total: number | null = null;
  for (const item of rest) {
    const value = usd(item);
    if (value !== null) total = (total ?? 0) + value;
  }
  return { first: items.slice(0, first), rest, usd: total };
}

/** A token deployment as the viewer's Not spam / Hide choices key it. */
export const deploymentKey = (token: PortfolioToken) =>
  `${token.chain}/${token.address}`;

export type InventoryCounts = {
  unverified: number;
  spam: number;
  hidden: number;
};
export function inventoryCounts(
  chains: readonly PortfolioChain[],
): InventoryCounts {
  const counts = { unverified: 0, spam: 0, hidden: 0 };
  for (const chain of chains) {
    counts.unverified += chain.unverified_count ?? 0;
    counts.spam += chain.suspected_spam_count ?? 0;
    counts.hidden += chain.hidden_count ?? 0;
  }
  return counts;
}

export type ChainValue = {
  chain: string;
  usd: number;
  location?: AomiServiceLocation;
};

/** The chain filter's rows: each chain holding value in the wallet filter
 * (priced tokens and positions, a cent or more), largest first. */
export function chainValues(
  response: PortfolioResponse,
  wallets: readonly PortfolioWalletInfo[],
  wallet: string,
): ChainValue[] {
  const values = new Map<string, number>();
  const locations = new Map<string, AomiServiceLocation>();
  const inventory = new Set<string>();
  const add = (chain: string, usd: number | null) => {
    if (usd !== null) values.set(chain, (values.get(chain) ?? 0) + usd);
  };
  for (const read of response.wallets) {
    if (wallet !== "all" && walletOf(read.wallet, wallets).id !== wallet)
      continue;
    for (const item of read.chains) {
      if (
        item.unverified_count ||
        item.suspected_spam_count ||
        item.hidden_count
      ) {
        inventory.add(item.chain);
        add(item.chain, 0);
      }
    }
    for (const token of read.tokens.valued) add(token.chain, token.usd);
    for (const service of read.services ?? []) {
      if (!service.accounts.length) continue;
      const key = serviceKey(service.location);
      locations.set(key, service.location);
      inventory.add(key);
      add(
        key,
        service.location.network === "mainnet"
          ? service.accounts.reduce(
              (sum, account) => sum + (account.usd ?? 0),
              0,
            )
          : 0,
      );
    }
    for (const group of read.packages)
      for (const position of group.positions) {
        const network = positionNetwork(position);
        if (!position.location) add(network, position.usd);
      }
  }
  return [...values]
    .filter(([chain, usd]) => Math.abs(usd) >= DUST_USD || inventory.has(chain))
    .map(([chain, usd]) => ({ chain, usd, location: locations.get(chain) }))
    .sort((a, b) => b.usd - a.usd);
}

/** Each wallet's value for the switcher, as the API totals it. */
export function walletTotals(
  response: PortfolioResponse,
  wallets: readonly PortfolioWalletInfo[],
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const read of response.wallets) {
    const wallet = walletOf(read.wallet, wallets);
    if (
      read.total_usd === 0 &&
      (read.unpriced > 0 ||
        read.services?.some(
          (s) => s.accounts.length > 0 || s.coverage === "failed",
        ) ||
        read.chains.some((chain) => chain.coverage !== "full")) &&
      !read.tokens.valued.some((token) => token.usd !== null) &&
      !read.packages.some((pkg) =>
        pkg.positions.some((position) => position.usd !== null),
      )
    )
      continue;
    totals.set(wallet.id, (totals.get(wallet.id) ?? 0) + read.total_usd);
  }
  return totals;
}

/** The wallets a response covers, in the account's order, then any address
 * read that no wallet lists. */
export function responseWallets(
  response: PortfolioResponse,
  wallets: readonly PortfolioWalletInfo[],
): PortfolioWalletInfo[] {
  const seen = new Map<string, PortfolioWalletInfo>();
  for (const read of response.wallets) {
    const wallet = walletOf(read.wallet, wallets);
    seen.set(wallet.id, wallet);
  }
  return [
    ...wallets.filter((wallet) => seen.has(wallet.id)),
    ...[...seen.values()].filter((wallet) => !wallets.includes(wallet)),
  ];
}

/** What a wallet holds on some chains, split off from the rest. */
function onChains(wallet: PortfolioWallet, chains: ReadonlySet<string>) {
  const on = <T extends { chain?: string }>(
    rows: readonly T[],
    keep: boolean,
  ) => rows.filter((row) => chains.has(row.chain ?? "") === keep);
  const part = (keep: boolean) => {
    const valued = on(wallet.tokens.valued, keep);
    const packages = wallet.packages
      .map((pkg) => ({ ...pkg, positions: on(pkg.positions, keep) }))
      .filter((pkg) => pkg.positions.length > 0);
    return {
      tokens: {
        valued,
        unverified: on(wallet.tokens.unverified, keep),
        suspected_spam: on(wallet.tokens.suspected_spam, keep),
      },
      packages,
      // As the API totals: valued tokens plus fully priced positions.
      usd:
        valued.reduce((sum, token) => sum + (token.usd ?? 0), 0) +
        packages
          .flatMap((pkg) => pkg.positions)
          .reduce((sum, position) => sum + (position.usd ?? 0), 0),
    };
  };
  return { on: part(true), off: part(false) };
}

/**
 * A newer read over the last one: where a wallet's chain is still unread
 * and the last read held something there, that chain's tokens and
 * positions from the last read stay (and count in
 * the wallet's total) until it is read. The chain stays `unread`, so the
 * header still counts it as reading. Nothing known blanks while it is read.
 */
export function keepKnown(
  last: PortfolioResponse,
  next: PortfolioResponse,
): PortfolioResponse {
  const before = new Map(
    last.wallets.map((wallet) => [addressKey(wallet.wallet), wallet]),
  );
  return {
    ...next,
    wallets: next.wallets.map((wallet) => {
      const old = before.get(addressKey(wallet.wallet));
      if (!old) return wallet;
      // Unread chains the last read knows something on.
      const held = new Set(
        [
          ...old.tokens.valued,
          ...old.tokens.unverified,
          ...old.tokens.suspected_spam,
          ...old.packages.flatMap((pkg) => pkg.positions),
        ].map((row) => row.chain),
      );
      const carry = new Set(
        wallet.chains
          .filter(
            (chain) => chain.coverage === "unread" && held.has(chain.chain),
          )
          .map((chain) => chain.chain),
      );
      if (carry.size === 0) return wallet;
      const known = onChains(old, carry).on;
      const now = onChains(wallet, carry);
      const merged = new Map(now.off.packages.map((pkg) => [pkg.package, pkg]));
      for (const pkg of known.packages) {
        const own = merged.get(pkg.package);
        merged.set(
          pkg.package,
          own
            ? { ...own, positions: [...own.positions, ...pkg.positions] }
            : pkg,
        );
      }
      return {
        ...wallet,
        tokens: {
          valued: [...now.off.tokens.valued, ...known.tokens.valued],
          unverified: [
            ...now.off.tokens.unverified,
            ...known.tokens.unverified,
          ],
          suspected_spam: [
            ...now.off.tokens.suspected_spam,
            ...known.tokens.suspected_spam,
          ],
        },
        packages: [...merged.values()],
        total_usd: wallet.total_usd - now.on.usd + known.usd,
      };
    }),
  };
}

/** The packages whose reader failed on a chain ("Morpho"), by name. */
export function failedPackages(chain: PortfolioChain): string[] {
  return (chain.packages ?? [])
    .filter((pkg) => pkg.coverage === "failed")
    .map((pkg) => pkg.name ?? packageName(pkg.package));
}

/** Where the read stands per chain, each chain once in API order: a chain
 * any wallet still reads is reading; else one any wallet failed is failed;
 * else one read in part is partial. */
export type ChainProgress = {
  chains: string[];
  reading: string[];
  failed: string[];
  partial: string[];
  balancesOnly: string[];
  /** Chains read in full or in part. */
  read: number;
};

/** Whether a chain is still being read: never read, or its fresh read's
 * first two stages (known balances, the first page) have not landed. The
 * background stage does not count: its rows are already shown. */
export const chainReading = (chain: PortfolioChain) =>
  (chain.coverage === "unread" && !chain.stage) ||
  chain.stage === "known" ||
  chain.stage === "first_page";

export function chainProgress(
  chains: readonly PortfolioChain[],
): ChainProgress {
  const seen = new Map<string, Set<PortfolioChain["coverage"] | "balances">>();
  const reads = new Set<string>();
  for (const chain of chains) {
    seen.set(
      chain.chain,
      (seen.get(chain.chain) ?? new Set()).add(
        chain.coverage === "partial" && chain.balances_only
          ? "balances"
          : chain.coverage,
      ),
    );
    if (chainReading(chain)) reads.add(chain.chain);
  }
  const ids = [...seen.keys()];
  const reading = ids.filter((id) => reads.has(id));
  const settled = [...seen].filter(([id]) => !reads.has(id));
  const failed = settled.flatMap(([id, coverage]) =>
    coverage.has("failed") || coverage.has("unread") ? [id] : [],
  );
  const partial = settled.flatMap(([id, coverage]) =>
    !failed.includes(id) && coverage.has("partial") ? [id] : [],
  );
  const balancesOnly = settled.flatMap(([id, coverage]) =>
    !failed.includes(id) && !partial.includes(id) && coverage.has("balances")
      ? [id]
      : [],
  );
  return {
    balancesOnly,
    chains: ids,
    reading,
    failed,
    partial,
    read: ids.length - reading.length - failed.length,
  };
}

/** Group the same observations as the summary, keeping each distinct
 * provider or protocol problem once even when many wallets share it. */
export function coverageDetails(chains: readonly ChainCoverage[]) {
  const progress = chainProgress(chains);
  return progress.chains.flatMap((id) => {
    const rows = chains.filter((row) => row.chain === id);
    const notes = new Set<string>();
    const affected = new Set<string>();
    const wallets = new Set<string>();
    let packageFailure = false;
    for (const row of rows) {
      wallets.add(row.wallet.id);
      if (chainReading(row) || row.coverage !== "full")
        affected.add(row.wallet.id);
      for (const pkg of row.packages ?? []) {
        if (pkg.coverage !== "failed") continue;
        affected.add(row.wallet.id);
        packageFailure = true;
        notes.add(
          `${pkg.name ?? packageName(pkg.package)} · Position read failed`,
        );
      }
      // Reader notes may contain raw RPC payloads or decoder errors.
      if (row.coverage === "failed") notes.add("Balances unavailable");
      else if (row.coverage === "unread") notes.add("Balances not read");
      else if (row.balances_only) notes.add("Position readers unavailable");
      else if (row.coverage === "partial")
        notes.add("Some holdings may be missing");
    }
    if (!affected.size) return [];
    const label = progress.reading.includes(id)
      ? "Reading"
      : progress.failed.includes(id)
        ? "Failed"
        : progress.partial.includes(id)
          ? "Partial"
          : progress.balancesOnly.includes(id)
            ? "Balances only"
            : "Position read failed";
    return [
      {
        id,
        label,
        danger: label === "Failed" || packageFailure,
        affected: affected.size,
        total: wallets.size,
        notes: [...notes],
      },
    ];
  });
}

/** Held tokens still waiting for a check in a background stage. */
export const tokensChecking = (chains: readonly PortfolioChain[]) =>
  chains.reduce(
    (sum, chain) => sum + (chain.stage === "rest" ? (chain.checking ?? 0) : 0),
    0,
  );

/** "5 of 8 chains read" while chains are read ("Reading 8 chains" before
 * the first one is done); null once none is left. */
export function readingText(progress: ChainProgress): string | null {
  if (progress.reading.length === 0) return null;
  const all = plural(progress.chains.length, "chain");
  return progress.read === 0 && progress.failed.length === 0
    ? `Reading ${all}`
    : `${progress.read} of ${all} read`;
}

/** One chain by name, more as a count: chains are never joined. */
const chainsPhrase = (ids: readonly string[], what: string) =>
  ids.length === 1
    ? `${tokenChainLabel(ids[0]!)} ${what}`
    : `${ids.length} chains ${what}`;

export type CoverageSummary = {
  /** "Ethereum partly read", "3 chains failed", "Morpho on Base failed",
   * or null when every chain and package read was full. */
  text: string | null;
  tone: Tone;
  /** The chains the text is about, for their marks. */
  chains: string[];
};

/** The coverage line after the freshness: what was not read in full. */
export function coverageSummary(
  chains: readonly ChainCoverage[],
): CoverageSummary {
  const { failed, partial, balancesOnly } = chainProgress(chains);
  const packages = [
    ...new Set(
      chains.flatMap((chain) =>
        failedPackages(chain).map(
          (name) => `${name} on ${tokenChainLabel(chain.chain)}`,
        ),
      ),
    ),
  ];
  const parts = [
    ...(failed.length ? [chainsPhrase(failed, "failed")] : []),
    ...(partial.length ? [chainsPhrase(partial, "partly read")] : []),
    ...(balancesOnly.length
      ? [
          balancesOnly.length === 1
            ? `Balances only on ${tokenChainLabel(balancesOnly[0]!)}`
            : `Balances only on ${balancesOnly.length} chains`,
        ]
      : []),
    ...(packages.length === 1
      ? [`${packages[0]} failed`]
      : packages.length > 1
        ? [`${packages.length} packages failed`]
        : []),
  ];
  return {
    text: parts.length ? parts.join(" · ") : null,
    tone:
      failed.length || packages.length
        ? "danger"
        : partial.length || balancesOnly.length
          ? "warning"
          : "neutral",
    chains: [...failed, ...partial, ...balancesOnly],
  };
}

/** The positions the "$" picker offers: with nothing typed the four largest;
 * else those whose title, ID, package, kind, chain or assets match. */
export function pickerPositions(
  rows: readonly PositionRow[],
  query: string,
  names?: ReadonlyMap<string, string>,
): PositionGroup[] {
  const needle = query.trim().toLowerCase();
  const markets = positionGroups(rows);
  if (!needle) return markets.slice(0, 4);
  return markets.filter(({ wallets, legs }) => {
    const { position } = wallets[0];
    return [
      positionTitle(position, names),
      position.id,
      packageName(position.package, names),
      kindLabel(position.kind),
      positionPlace(position),
      position.location?.name,
      ...legs.map((leg) => leg.symbol ?? ""),
    ]
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });
}

/** The held tokens the "$" picker offers: valued groups worth a cent or
 * more (never unverified, spam or dust), largest first; with nothing typed
 * the four largest, else those whose symbol, name or chains match. */
export function pickerTokens(
  groups: readonly TokenGroup[],
  query: string,
): TokenGroup[] {
  const needle = query.trim().toLowerCase();
  const held = groups
    .flatMap((group) =>
      group.serviceRows.length ? tokenGroups(group.rows) : [group],
    )
    .filter((group) => group.usd !== null && group.usd >= DUST_USD)
    .sort((a, b) => byValue(a.usd!, b.usd!));
  if (!needle) return held.slice(0, 4);
  return held.filter((group) =>
    [
      group.symbol,
      group.name ?? "",
      ...group.chains.map((held) => tokenChainLabel(held.chain)),
    ]
      .join(" ")
      .toLowerCase()
      .includes(needle),
  );
}

export type { PortfolioWallet };
