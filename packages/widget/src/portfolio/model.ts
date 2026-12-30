import {
  type PortfolioWalletInfo,
  packageName,
  addressKey,
  plural,
  DUST_USD,
  walletOf,
  formatUsd,
} from "@aomi-labs/client/trace";
import {
  type PortfolioChain,
  type PortfolioKind,
  type PortfolioLeg,
  type PortfolioPerp,
  type PortfolioPosition,
  type PortfolioPrice,
  type PortfolioRange,
  type PortfolioResponse,
  type PortfolioToken,
  type PortfolioTokenChoice,
  type PortfolioWallet,
  chainService,
  isTestnetService,
  tokenChainLabel,
} from "@aomi-labs/client";
import { formatAmount, shortAddress } from "@/lib/format";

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
      wallet.packages.some((pkg) => pkg.positions.length > 0),
  );
}

export type KindMeta = {
  label: string;
  /** What the kind's buttons do, after "Ask Aomi". */
  verbs: readonly Verb[];
};

export type Verb =
  | "Deposit"
  | "Withdraw"
  | "Borrow"
  | "Repay"
  | "Increase"
  | "Reduce"
  | "Claim"
  | "Claim fees"
  | "Claim rewards"
  | "Exit";

/** The nine kinds: a label and the kind's own buttons. */
export const KINDS: Record<PortfolioKind, KindMeta> = {
  receipt: { label: "Receipt", verbs: ["Deposit", "Withdraw"] },
  vault: { label: "Vault", verbs: ["Deposit", "Withdraw", "Claim rewards"] },
  "pool-share": {
    label: "Pool",
    verbs: ["Deposit", "Withdraw", "Claim rewards"],
  },
  concentrated: {
    label: "Range",
    verbs: ["Deposit", "Withdraw", "Claim fees", "Claim rewards"],
  },
  lending: {
    label: "Lending",
    verbs: ["Deposit", "Withdraw", "Borrow", "Repay", "Claim rewards"],
  },
  staked: { label: "Staked", verbs: ["Deposit", "Withdraw", "Claim rewards"] },
  claim: { label: "Claim", verbs: ["Claim"] },
  perp: { label: "Perp", verbs: ["Increase", "Reduce", "Exit"] },
  contingent: { label: "Contingent", verbs: ["Claim"] },
};

const knownKind = (kind: string): kind is PortfolioKind => kind in KINDS;

export const kindLabel = (kind: string) =>
  knownKind(kind) ? KINDS[kind].label : "Position";

/** Leave more precision for fees and receipt conversions in the open sheet. */
export function detailAmount(value: number): string {
  if (!Number.isFinite(value) || Math.abs(value) >= 1e15)
    return formatAmount(value);
  return value.toLocaleString("en-US", {
    maximumSignificantDigits: 8,
    notation: value && Math.abs(value) < 1e-8 ? "scientific" : "standard",
  });
}

/** Freshness window for stored portfolio reads. */
export const FRESH_ENOUGH_MS = 60_000;

export const changeTone = (percent: number): Tone =>
  Math.abs(percent) < 0.005 ? "neutral" : percent > 0 ? "success" : "danger";

/** The tone of an amount that counts however small it is. */
export const amountTone = (usd: number): Tone =>
  usd === 0 ? "neutral" : usd > 0 ? "success" : "danger";

/** A position with the wallet that holds it. */
export type PositionRow = {
  /** A trade on an exchange: the wallet's USDC there, outside any trade. */
  free?: PortfolioToken;
  chainRead?: PortfolioChain;
  position: PortfolioPosition;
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
  leg.symbol || shortAddress(leg.asset);

export function positionSource(source: string) {
  return source === "api"
    ? "Protocol API"
    : source === "chain"
      ? "Read on chain"
      : "Unknown source";
}

/** "0.5 XAU": a perp's size, in the base asset of its market. */
export const perpSize = ({ market, size }: PortfolioPerp) =>
  market && size !== null
    ? `${detailAmount(size)} ${market.split("/")[0]}`
    : null;

export const perpLeverage = ({ size_usd, collateral_usd }: PortfolioPerp) =>
  size_usd !== null && collateral_usd !== null && collateral_usd > 0
    ? Number((size_usd / collateral_usd).toFixed(2))
    : null;

/** Unrealized profit or loss, as the venue states it or from the equity. */
export const perpPnl = (perp: PortfolioPerp) =>
  perp.unrealized_pnl_usd ??
  (perp.equity_usd != null && perp.collateral_usd !== null
    ? perp.equity_usd - perp.collateral_usd
    : null);

/** `+$2.00`, `−$0.46`: signed, and neutral at zero. */
export function signedUsd(usd: number, show = formatUsd) {
  const text = show(Math.abs(usd));
  return /[1-9]/.test(text) ? (usd < 0 ? "−" : "+") + text : text;
}

/** What a balance gained or lost over a day in which its price moved by
 * `percent`. */
export const dayChange = (usd: number, percent: number) =>
  percent > -100 ? usd - usd / (1 + percent / 100) : null;

export const activeLeg = (leg: PortfolioLeg) =>
  leg.raw !== "0" &&
  (leg.sign !== 0 || leg.role === "long" || leg.role === "short");

/** The legs counted in a position's value, fees included. */
export const valueLegs = (position: PortfolioPosition) =>
  position.legs.filter((leg) => leg.sign !== 0);

/** Sums the legs' value; null when one has no price. */
export const legsUsd = (legs: readonly PortfolioLeg[]) =>
  legs.reduce<number | null>((sum, leg) => addAmount(sum, leg.usd), 0);

/** Under a cent: in the total, not worth a row. */
export const isCrumb = ({ usd }: PortfolioLeg) =>
  usd !== null && Math.abs(usd) < DUST_USD;

/** The assets worth a row, unless crumbs are all there is. */
export function listedLegs(legs: readonly PortfolioLeg[]) {
  const held = legs.filter((leg) => leg.raw !== "0");
  const worth = held.filter((leg) => !isCrumb(leg));
  return worth.length ? worth : held;
}

/** What a leg earns, or costs when it is a debt, in a year. */
export const legInterest = ({ usd, rate }: PortfolioLeg) =>
  usd === null || rate == null ? null : usd * rate;

/** A lending position's interest over a year, debt subtracted. Null unless
 * every asset states its rate and price. */
export function yearlyInterest(legs: readonly PortfolioLeg[]) {
  const counted = legs.filter(
    (leg) => leg.sign !== 0 && leg.raw !== "0" && !isCrumb(leg),
  );
  if (!counted.length) return null;
  return counted.reduce<number | null>((sum, leg) => {
    const interest = legInterest(leg);
    return addAmount(sum, interest === null ? null : interest * leg.sign);
  }, 0);
}

const legPrice = ({ price, usd, amount }: PortfolioLeg) =>
  price?.usd ?? (usd !== null && amount ? usd / amount : null);

/** Priced within 3% of a dollar. */
export const isStable = (price: number | null) =>
  price !== null && Math.abs(price - 1) <= 0.03;

/** The price at which a loan is liquidated, when only one price can move it:
 * one supplied asset that is no stablecoin, and only stablecoins owed. */
export function liquidationPrice({ kind, legs, health }: PortfolioPosition) {
  const held = legs.filter((leg) => leg.raw !== "0" && !isCrumb(leg));
  const supplied = held.filter((leg) =>
    ["supplied", "collateral"].includes(leg.role),
  );
  const debts = held.filter((leg) => leg.role === "borrowed");
  const factor = health?.factor;
  const price = supplied.length === 1 ? legPrice(supplied[0]!) : null;
  if (
    kind !== "lending" ||
    !factor ||
    factor <= 1 ||
    price === null ||
    isStable(price) ||
    !debts.length ||
    !debts.every((leg) => isStable(legPrice(leg)))
  )
    return null;
  return { leg: supplied[0]!, price, at: price / factor };
}

/** A pool's price bounds in the second token per first, and what the
 * position turns into beyond each. Null when the pool does not say enough. */
export function rangePrices(
  { lower, upper, current, bin_step_bps: step }: PortfolioRange,
  legs: readonly PortfolioLeg[],
) {
  // Pool order includes the side with zero balance.
  const [base, quote] = legs.filter((leg) => leg.role === "underlying");
  if (base?.decimals == null || quote?.decimals == null) return null;
  const [baseUnit, quoteUnit] = [10 ** base.decimals, 10 ** quote.decimals];
  const price = (index: number) =>
    ((1 + (step ?? 1) / 10_000) ** index * baseUnit) / quoteUnit;
  const [low, high] = [price(lower), price(upper)];
  if (!(low > 0 && high >= low && Number.isFinite(high))) return null;
  const now = current == null ? NaN : price(current);
  return {
    base,
    quote,
    low,
    high,
    spot: now > 0 && Number.isFinite(now) ? now : null,
  };
}

/** What the wallet holds to have the position ("aEthWETH", "NFT #1419047"). */
export function heldAs(position: PortfolioPosition): string | null {
  const held = position.legs.filter((leg) => leg.role === "held");
  if (held.length > 0) return held.map(legSymbol).join(", ");
  if (!position.id) return null;
  return /^\d+$/.test(position.id)
    ? `#${position.id}`
    : shortAddress(position.id);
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
  if (position.perp?.market)
    return `${position.perp.market} ${position.perp.side}`;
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
    case "vault": {
      // A share nothing names yet: its vault, never its address.
      const held = position.legs.filter((leg) => leg.role === "held");
      if (held.length > 0 && held.every((leg) => leg.symbol))
        return held.map(legSymbol).join(", ");
      return [
        packageName(position.package, names),
        assets.join(" / "),
        position.kind === "vault" ? "vault" : "",
      ]
        .filter(Boolean)
        .join(" ");
    }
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
  if (position.usd === null)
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
  const leverage = position.perp && perpLeverage(position.perp);
  if (leverage != null)
    return { text: `${leverage.toFixed(2)}× leverage`, tone: "neutral" };
  if (position.kind === "claim") {
    const { ready, waiting } = claimLegs(position.legs);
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

/** A claim's legs that can be claimed now, and those still waiting. */
export function claimLegs(legs: readonly PortfolioLeg[]) {
  const held = legs.filter((leg) => leg.raw !== "0");
  const ready = held.filter((leg) =>
    leg.state ? leg.state === "ready" : isClaimable(leg),
  );
  const waiting = held.filter(
    (leg) =>
      (leg.state ?? (leg.role === "underlying" && "waiting")) === "waiting",
  );
  return { ready, waiting };
}

const missingDebtPrice = (position: PortfolioPosition) =>
  position.legs.some(
    (leg) => leg.sign < 0 && leg.raw !== "0" && leg.usd === null,
  );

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

/** What a button needs to find in the position before it is offered. */
const NEEDS: Partial<Record<Verb, string>> = {
  Repay: "borrowed",
  "Claim fees": "fees",
  "Claim rewards": "reward",
};

/** The kind's buttons for this position: Repay only with debt, and a claim
 * only when there is something to claim. */
export function positionVerbs({ kind, legs }: PortfolioPosition): Verb[] {
  const verbs = knownKind(kind) ? KINDS[kind].verbs : [];
  return verbs.filter((verb) => {
    const role =
      verb === "Claim" && kind === "claim" ? "claimable" : NEEDS[verb];
    return !role || legs.some((leg) => leg.role === role && leg.raw !== "0");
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
    case "Deposit": {
      const leg = only(["supplied", "collateral", "underlying", "staked"]);
      return leg ? `Deposit ${legSymbol(leg)} into` : "Deposit into";
    }
    case "Borrow": {
      const leg = only(["borrowed"]);
      return leg ? `Borrow ${legSymbol(leg)} on` : "Borrow on";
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
    case "Claim rewards":
      return `${verb} from`;
    case "Increase":
    case "Reduce":
    case "Exit":
      return verb;
  }
}

export type PortfolioFilter = {
  /** A wallet id, or "all". */
  wallet: string;
  /** A chain as the API names it, or "all". */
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
  /** Where it is held, largest first; balances under a cent are left out. */
  chains: ChainHolding[];
  wallets: WalletHolding[];
  /** Balances under a cent: in the total, not listed. */
  dust: number;
};

/** The group a token joins; a read without one joins nothing, and a test
 * balance never joins real money. */
const groupOf = (token: PortfolioToken) =>
  !token.group
    ? deploymentKey(token)
    : isTestnetService(token.chain)
      ? `${token.chain}/${token.group}`
      : token.group;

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
        const [a, b] = [legInterest(prev), legInterest(leg)];
        const usd = addAmount(prev.usd, leg.usd);
        prev.rate = a !== null && b !== null && usd ? (a + b) / usd : undefined;
        prev.raw = (BigInt(prev.raw) + BigInt(leg.raw)).toString();
        prev.amount = addAmount(prev.amount, leg.amount);
        prev.usd = usd;
      }
    }
  }
  return [...legs.values()].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0));
}

function groupRows<T>(rows: readonly T[], keyOf: (row: T) => string) {
  const groups = new Map<string, [T, ...T[]]>();
  for (const row of rows) {
    const key = keyOf(row);
    const members = groups.get(key);
    if (members) members.push(row);
    else groups.set(key, [row]);
  }
  return [...groups];
}

function pricedFirst(a: Pick<Holding, "usd">, b: Pick<Holding, "usd">) {
  return a.usd === null || b.usd === null
    ? Number(a.usd === null) - Number(b.usd === null)
    : b.usd - a.usd;
}

/** Real money before test balances. */
export const realFirst = (
  a: TokenGroup | PositionGroup,
  b: TokenGroup | PositionGroup,
) => Number(onTestnet(a)) - Number(onTestnet(b));

export function positionGroups(rows: readonly PositionRow[]): PositionGroup[] {
  return groupRows(rows, marketKey)
    .map(([group, wallets]) => ({
      group,
      wallets,
      usd: wallets.reduce<number | null>(
        (sum, row) => addAmount(sum, row.position.usd),
        0,
      ),
      legs: marketLegs(wallets),
    }))
    .sort((a, b) => realFirst(a, b) || pricedFirst(a, b));
}

function holdings<T extends Holding>(
  rows: readonly TokenRow[],
  key: (row: TokenRow) => string,
  make: (row: TokenRow) => Omit<T, keyof Holding>,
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
export function tokenGroups(rows: readonly TokenRow[]): TokenGroup[] {
  const by = groupRows(rows, ({ token }) => groupOf(token));
  const groups = by.map(([group, sorted]): TokenGroup => {
    sorted.sort((a, b) => (b.token.usd ?? 0) - (a.token.usd ?? 0));
    const listed = sorted.filter(
      ({ token }) => token.usd === null || token.usd >= DUST_USD,
    );
    const shown = listed.length ? listed : sorted;
    const first = (pick: (token: PortfolioToken) => string | null) =>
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
      price: sorted.find(({ token }) => token.price)?.token.price ?? null,
      rows: sorted,
      chains: holdings<ChainHolding>(
        shown,
        ({ token }) => token.chain,
        ({ token }) => ({ chain: token.chain }),
      ),
      wallets: holdings<WalletHolding>(
        shown,
        ({ wallet }) => wallet.id,
        ({ wallet, address }) => ({ wallet, address }),
      ),
      dust: sorted.length - shown.length,
    };
  });
  return groups.sort((a, b) => realFirst(a, b) || pricedFirst(a, b));
}

/** A group without what an exchange holds, which only its package can move. */
export function walletGroup(group: TokenGroup): TokenGroup | undefined {
  const rows = group.rows.filter(({ token }) => !chainService(token.chain));
  return rows.length === group.rows.length ? group : tokenGroups(rows)[0];
}

/** Whether a holding is on a test network: shown, and in no total. */
export const onTestnet = (item: TokenGroup | PositionGroup) =>
  isTestnetService(
    "legs" in item ? item.wallets[0].position.chain : item.rows[0]!.token.chain,
  );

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
  /** Something listed sits on a test network and is in none of the sums. */
  testnet: boolean;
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
    testnet: false,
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
      valued.push({ token, ...row });
      if (isTestnetService(token.chain)) {
        view.testnet = true;
        continue;
      }
      view.quotedAt = oldest([view.quotedAt, token.price?.observed_at]);
      if (token.usd !== null) {
        view.hasPricedToken = true;
        view.tokensTotal += token.usd;
      }
    }
    for (const group of read.packages)
      for (const position of group.positions) {
        if (!inChain(position.chain)) continue;
        view.updatedAt = oldest([view.updatedAt, position.updated_at]);
        const testnet = isTestnetService(position.chain);
        const summary = addPosition(
          testnet ? new Map() : view.breakdown,
          position,
        );
        const list = summary.dust ? view.dustPositions : view.positions;
        list.push({
          position,
          free:
            position.perp && chainService(position.chain)
              ? read.tokens.valued.find(
                  ({ chain, symbol }) =>
                    chain === position.chain && symbol === "USDC",
                )
              : undefined,
          ...row,
          chainRead: read.chains.find(
            (chain) => chain.chain === position.chain,
          ),
        });
        if (testnet) {
          view.testnet = true;
          continue;
        }
        view.quotedAt = oldest([view.quotedAt, summary.quotedAt]);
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
  for (const group of tokenGroups(valued)) {
    if (group.usd === null && !onTestnet(group)) view.unpriced += 1;
    if (group.usd !== null && group.usd < DUST_USD) view.dustTokens.push(group);
    else view.tokens.push(group);
  }
  view.dust = view.dustTokens.length + view.dustPositions.length;
  view.positions.sort((a, b) =>
    byValue(positionValue(a.position), positionValue(b.position)),
  );
  view.assets += view.tokensTotal;
  view.net = view.tokensTotal + view.positionsTotal;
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

export type ChainValue = { chain: string; usd: number };

/** The chain filter's rows: each chain holding value in the wallet filter
 * (priced tokens and positions, a cent or more), largest first. */
export function chainValues(
  response: PortfolioResponse,
  wallets: readonly PortfolioWalletInfo[],
  wallet: string,
): ChainValue[] {
  const values = new Map<string, number>();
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
    for (const group of read.packages)
      for (const position of group.positions) add(position.chain, position.usd);
  }
  return [...values]
    .filter(([chain, usd]) => Math.abs(usd) >= DUST_USD || inventory.has(chain))
    .map(([chain, usd]) => ({ chain, usd }))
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
  const on = <T extends { chain: string }>(rows: readonly T[], keep: boolean) =>
    rows.filter((row) => chains.has(row.chain) === keep);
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
      // As the API totals: valued tokens plus fully priced positions, off
      // test networks.
      usd: [...valued, ...packages.flatMap((pkg) => pkg.positions)]
        .filter((row) => !isTestnetService(row.chain))
        .reduce((sum, row) => sum + (row.usd ?? 0), 0),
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
      else if (row.balances_only) notes.add("Not supported here");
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
    : `${ids.length} networks ${what}`;

export type CoverageSummary = {
  /** "Ethereum partly read", "3 networks failed", "Morpho on Base failed",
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
            : `Balances only on ${balancesOnly.length} networks`,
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
      tokenChainLabel(position.chain),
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
    .flatMap((group) => walletGroup(group) ?? [])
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
