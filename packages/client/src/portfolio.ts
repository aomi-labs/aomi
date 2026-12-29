import type { AomiServiceLocation } from "./service-location";

// The portfolio API: `GET /v1/portfolio?wallets=…`,
// `GET /v1/portfolio/position?key=…` and `GET /v1/prices/history`. Field names follow the backend's
// `aomi-portfolio` view (`WalletView`, `PositionView`, …) one to one.

/** How much of one chain a read saw. */
export type PortfolioCoverage = "full" | "partial" | "unread" | "failed";

/** One chain's read state. */
export type PortfolioChain = {
  /** CAIP-2, e.g. `eip155:8453`. */
  chain: string;
  coverage: PortfolioCoverage;
  /** A complete balance scan without position readers. Combined coverage stays partial. */
  balances_only?: boolean;
  note: string | null;
  block: number | null;
  /** Discovery pages read this time. */
  pages: number;
  /** Where the answer came from: this read (`read`) or what was stored. */
  from: string;
  /** Unix seconds. */
  updated_at: number;
  /** Each package with something to read here: whether its reader
   * answered. Empty for a stored answer. */
  packages?: PortfolioPackageCoverage[];
  /** Where this chain's running fresh read is: `known` (native, trusted
   * tokens and stored positions), `first_page`, `rest` (later pages and
   * token checks, in the background) or `done` (no read runs). */
  stage?: PortfolioStage;
  /** Held tokens still waiting for a check while `rest` runs. */
  checking?: number;
  /** Counts after applying this account's choices, scoped to this chain. */
  unverified_count?: number;
  suspected_spam_count?: number;
  hidden_count?: number;
};

/** The stage a chain's fresh read has reached. */
export type PortfolioStage = "known" | "first_page" | "rest" | "done";

/** One package's read on one chain. */
export type PortfolioPackageCoverage = {
  package: string;
  /** The package's display name. */
  name: string | null;
  /** `full` (its reader answered) or `failed`. */
  coverage: PortfolioCoverage;
  note: string | null;
};

/** A price as shown: its value, source, time and basis. */
export type PortfolioPrice = {
  usd: number;
  source: string;
  basis: string;
  /** Unix seconds. */
  observed_at: number;
  /** The change over the last 24 hours, in percent. */
  change_24h: number | null;
};

/** One token balance. */
export type PortfolioToken = {
  /** Balance observation time in Unix seconds, independent of price. */
  updated_at?: number;
  chain: string;
  /** Normal-form address, or `native`. */
  address: string;
  /** The ticker a vouched token shows; else what it claims (data only). */
  symbol: string | null;
  /** The token's name; a chain's own coin is named too ("Ether"). */
  name: string | null;
  /** The asset this balance is one deployment of: the same value joins it
   * across chains and wallets (ETH on Base and on Arbitrum; never WETH). */
  group: string;
  decimals: number | null;
  raw: string;
  amount: number | null;
  usd: number | null;
  price: PortfolioPrice | null;
  icon: string | null;
};

/** A wallet's tokens in three verdicts; only `valued` is counted. */
export type PortfolioTokens = {
  valued: PortfolioToken[];
  unverified: PortfolioToken[];
  suspected_spam: PortfolioToken[];
};

/** One leg of a position. */
export type PortfolioLeg = {
  price?: PortfolioPrice | null;
  /** held, total-supply, reserve, underlying, supplied, borrowed, collateral,
   * staked, reward, claimable, fees, long, short or outcome. */
  role: string;
  asset: string;
  symbol: string | null;
  /** The token's mark (`token:<id>`); null when the registry has none. */
  icon: string | null;
  decimals: number | null;
  raw: string;
  amount: number | null;
  usd: number | null;
  /** +1 an asset, -1 a debt, 0 a fact (total supply, the shares themselves). */
  sign: number;
  /** Claim positions: `ready` (claimable now) or `waiting`. */
  state?: "ready" | "waiting" | null;
  /** Claim positions: the request id. */
  request?: string | null;
};

/** A lending account's health as the backend states it. */
export type PortfolioHealth = {
  /** Whether it owes anything. */
  debt: boolean;
  /** Debt over supply when both are priced (not the protocol's factor). */
  debt_to_supply: number | null;
  /** The protocol's own health factor, where its reader reports it
   * (liquidation below 1). */
  factor?: number | null;
};

/** Pool order follows the first two underlying legs. Tick upper bounds are
 * exclusive. Bin ranges include the upper bin and specify their step. */
export type PortfolioRange = {
  lower: number;
  upper: number;
  liquidity: string;
  current?: number;
  bin_step_bps?: number;
};

/** Service quantities are decimal strings in native units, never ERC-20 raw balances. */
export type PortfolioServiceHolding = {
  id: string;
  asset: string | null;
  /** Release-specific icon key resolved by the host. */
  icon?: string | null;
  symbol: string;
  amount: string;
  available: string | null;
};

export type PortfolioServiceAccount = {
  id: string;
  label: string | null;
  holdings: PortfolioServiceHolding[];
  equity_usd: string | null;
  available_usd: string | null;
  /** Only this value counts towards net worth, once. Null on test networks. */
  usd: number | null;
  unpriced: number;
};

export type PortfolioService = {
  location: AomiServiceLocation;
  coverage: PortfolioCoverage;
  updated_at: number;
  accounts: PortfolioServiceAccount[];
};

/** What is known of a trade. Service P&L is already reflected in the account. */
export type PortfolioPerp = {
  /** The venue's name for it ("XAU/USD", "SOL"). */
  market: string | null;
  side: "long" | "short";
  /** In the market's base asset. */
  size: number | null;
  size_usd: number | null;
  collateral_usd: number | null;
  equity_usd?: number;
  unrealized_pnl_usd?: number;
  entry_usd: number | null;
  mark_usd: number | null;
  liquidation_usd: number | null;
};

/** The nine position kinds. */
export type PortfolioKind =
  | "receipt"
  | "vault"
  | "pool-share"
  | "concentrated"
  | "lending"
  | "staked"
  | "claim"
  | "perp"
  | "contingent";

/** One position. */
export type PortfolioPosition = {
  /** Opaque; the agent's position read takes it back. */
  key: string;
  /** A display name from the package and the legs ("Steakhouse USDC",
   * "WETH / USDC pool", "Aave V3 Pool"). */
  name?: string | null;
  chain?: string;
  /** A service position uses a location and account instead of a chain and contract. */
  location?: AomiServiceLocation;
  account?: string;
  package: string;
  part: string | null;
  reader: string;
  /** One of `PortfolioKind`; an unknown kind is shown generically. */
  kind: string;
  /** The position's mark (`token:<id>` or `package:<slug>`); null means the
   * package's own mark. */
  icon: string | null;
  contract?: string;
  id: string | null;
  legs: PortfolioLeg[];
  health: PortfolioHealth | null;
  range?: PortfolioRange;
  perp?: PortfolioPerp;
  /** Pricing comes from market legs, position equity or the parent account. */
  basis: string;
  /** `chain` (a reader at a pinned block) or `api`. */
  source: string;
  /** Net value. Null when unpriced or covered by the service account. */
  usd: number | null;
  /** The priced part of the net value. */
  known_usd: number;
  block: number | null;
  updated_at: number;
};

/** One package's positions in one wallet. */
export type PortfolioPackage = {
  package: string;
  /** The package's display name. */
  name: string | null;
  positions: PortfolioPosition[];
};

/** One wallet's portfolio. */
export type PortfolioWallet = {
  /** Whole-wallet evidence, independent of pricing and the poll revision. */
  observation?: {
    revision: string;
    state: "fresh" | "partial" | "stale" | "unsupported" | "confirmed_zero";
    observed_at: number | null;
    fresh_until: number | null;
  } | null;
  /** The address read. */
  wallet: string;
  /** `evm` or `svm`. */
  family: string;
  chains: PortfolioChain[];
  tokens: PortfolioTokens;
  /** Positions grouped by package. */
  packages: PortfolioPackage[];
  services?: PortfolioService[];
  /** Valued tokens plus priced positions and live net account values. */
  total_usd: number;
  /** Positions or valued tokens left out of the total for want of a price. */
  unpriced: number;
  unpriced_debt?: number;
  updated_at: number;
};

export type PortfolioResponse = {
  wallets: PortfolioWallet[];
  revision?: string;
};
export type PortfolioUpdate =
  | PortfolioResponse
  | { unchanged: true; revision: string };

export type PortfolioTokenChoice = "not_spam" | "hidden" | null;
export type PortfolioInventoryQuery = {
  wallets: readonly string[];
  chain?: string;
  kind: "unverified" | "suspected_spam" | "hidden";
  q?: string;
  offset: number;
  limit: number;
};
export type PortfolioInventory = {
  rows: {
    wallet: string;
    token: PortfolioToken;
    choice: PortfolioTokenChoice;
  }[];
  total: number;
};
/** A position read again at one new block, for an action. */
export type FreshPortfolioPosition = {
  /** Null when its reader no longer returns it. */
  position: PortfolioPosition | null;
  /** What the wallet can spend of the position's assets at that block. */
  balances: {
    asset: string;
    symbol: string | null;
    decimals: number | null;
    raw: string;
    amount: number | null;
  }[];
  block: number | null;
  /** Unix seconds. */
  read_at: number;
};

/** What `aomi.portfolio.get` takes: any number of wallet ids or addresses. */
export type PortfolioQuery = {
  wallets: readonly string[];
  /** Wait for every stage of a fresh read. Otherwise known holdings may
   * arrive before discovery. Follow each chain's `stage` in stored reads. */
  full?: boolean;
  /** Answer from what is stored only (fast; may be older). */
  stored?: boolean;
  /** Require a read started after a confirmed transaction. */
  confirmed?: boolean;
};

/** How far back a price history reaches. */
export type PriceHistorySpan = "7d" | "30d" | "1y";

/** What `GET /v1/prices/history` takes. */
export type PriceHistoryQuery = {
  /** `<caip2>/<address>` or `<caip2>/native`. */
  asset: string;
  span: PriceHistorySpan;
};

/** One asset's USD price over a span, oldest point first. */
export type PriceHistoryResponse = {
  asset: string;
  span: PriceHistorySpan;
  /** `[unix seconds, usd]`. */
  points: [number, number][];
  source: string;
  /** Unix seconds. */
  fetched_at: number;
};
