// The portfolio API: `GET /v1/portfolio?wallets=…`,
// `GET /v1/portfolio/position?key=…` and `GET /v1/prices/history`. Field names follow the backend's
// `aomi-portfolio` view (`WalletView`, `PositionView`, …) one to one.

/** How much of one chain a read saw. */
export type PortfolioCoverage = "full" | "partial" | "unread" | "failed";

/** One chain's read state. */
export type PortfolioChain = {
  /** CAIP-2, e.g. `eip155:8453`, or an exchange as
   * `service:<publisher>:<package>:<network>`. */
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
  /** Claim positions: when it was asked for, in Unix seconds. */
  since?: number;
  /** Lending: what the asset earns or costs in a year, as a fraction
   * (`0.0128`). */
  rate?: number;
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
  /** The pool's fee on a trade, in millionths (`500` is 0.05%). */
  fee_ppm?: number;
};

/** What is known of a trade. Only equity counts towards net worth. */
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
  /** Whether the collateral backs this trade alone or every trade. */
  margin_mode?: "isolated" | "cross";
  /** Funding a day at the current rate. Negative when the holder pays. */
  funding_day_usd?: number;
  /** Funding since the trade opened. Negative when the holder paid. */
  funding_usd?: number;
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
  chain: string;
  package: string;
  part: string | null;
  reader: string;
  /** One of `PortfolioKind`; an unknown kind is shown generically. */
  kind: string;
  /** The position's mark (`token:<id>` or `package:<slug>`); null means the
   * package's own mark. */
  icon: string | null;
  /** None for a trade on an exchange. */
  contract?: string;
  id: string | null;
  legs: PortfolioLeg[];
  health: PortfolioHealth | null;
  range?: PortfolioRange;
  perp?: PortfolioPerp;
  /** Market-priced legs or venue-reported equity. */
  basis: string;
  /** `chain` (a reader at a pinned block) or `api`. */
  source: string;
  /** Net value; null when a leg has no price. */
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
  /** Valued tokens plus positions with every leg priced, test networks
   * excluded. */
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
export type PortfolioPositionResponse = { position: PortfolioPosition };

/** What `getPortfolioPositionDetails` takes. */
export type PortfolioDetailsQuery = {
  /** The position's key. */
  key: string;
  span: PriceHistorySpan;
};

/** What a position earns, measured from what one share was worth. */
export type PortfolioYield = {
  /** A year at the pace of the latest point, as a fraction, after the
   * vault's fee. */
  rate: number;
  /** The same over the last 30 days, or since the vault began. */
  average: number;
  /** `[unix seconds, fraction a year]`, oldest first. A new vault has fewer
   * than the span asked for. */
  points: [number, number][];
};

/** Slower facts of one position, read when it is opened. A field is absent
 * when nobody states it. */
export type PortfolioDetails = {
  yield?: PortfolioYield;
  /** All that the vault or pool holds. */
  size_usd?: number;
  /** What the vault can pay out now. */
  available_usd?: number;
  /** The vault's share of the yield, as a fraction. */
  fee?: number;
  /** Who runs it. */
  manager?: string;
  /** What the vault lent against, largest first. Shares are fractions of the
   * whole vault. */
  backing?: PortfolioBacking[];
};

export type PortfolioBacking = {
  asset: string;
  symbol: string | null;
  icon: string | null;
  share: number;
};

export type PortfolioDetailsResponse = {
  key: string;
  span: PriceHistorySpan;
  details: PortfolioDetails;
};

/** What `getPortfolio` takes: any number of wallet ids or addresses. */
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
