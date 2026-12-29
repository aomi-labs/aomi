// The portfolio API as the backend states it. `pnpm update:backend-openapi`
// regenerates the types from its contract.
import type { components } from "./generated/backend";

type Backend = components["schemas"];

/** How much of one chain a read saw. */
export type PortfolioCoverage = Backend["Coverage"];
/** The stage a chain's fresh read has reached. */
export type PortfolioStage = Backend["Stage"];
/** One package's read on one chain. */
export type PortfolioPackageCoverage = Backend["PackageCoverage"];
/** One chain's read state. */
export type PortfolioChain = Backend["ChainView"];
/** A price as shown: its value, source, time and basis. */
export type PortfolioPrice = Backend["PriceView"];
/** One token balance. */
export type PortfolioToken = Backend["TokenView"];
/** A wallet's tokens in three verdicts; only `valued` is counted. */
export type PortfolioTokens = Backend["Tokens"];
/** One leg of a position. */
export type PortfolioLeg = Backend["LegView"];
/** A lending account's health as the backend states it. */
export type PortfolioHealth = Backend["Health"];
/** The bounds of a concentrated position. */
export type PortfolioRange = Backend["Range"];
export type PortfolioServiceHolding = Backend["ServiceHolding"];
export type PortfolioServiceAccount = Backend["ServiceAccount"];
export type PortfolioService = Backend["ServiceView"];
/** What is known of a trade. */
export type PortfolioPerp = Backend["Perp"];
/** One position. An unknown `kind` is shown generically. */
export type PortfolioPosition = Backend["PositionView"];
/** The positions of one package. */
export type PortfolioPackage = Backend["PackageView"];
/** One wallet's portfolio. */
export type PortfolioWallet = Backend["WalletView"];
export type PortfolioResponse = Backend["PortfolioResponse"];
export type PortfolioUpdate = Backend["PortfolioUpdate"];
export type PortfolioTokenChoice = Backend["TokenChoice"] | null;
export type PortfolioInventory = Backend["PortfolioInventory"];
/** A position read again at one new block, for an action. */
export type FreshPortfolioPosition = Backend["FreshPosition"];
/** One asset's USD price over a span, oldest point first. */
export type PriceHistoryResponse = Backend["PriceHistoryResponse"];
/** How far back a price history reaches. */
export type PriceHistorySpan = PriceHistoryResponse["span"];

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

export type PortfolioInventoryQuery = {
  wallets: readonly string[];
  chain?: string;
  kind: "unverified" | "suspected_spam" | "hidden";
  q?: string;
  offset: number;
  limit: number;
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

/** What `GET /v1/prices/history` takes. */
export type PriceHistoryQuery = {
  /** `<caip2>/<address>` or `<caip2>/native`. */
  asset: string;
  span: PriceHistorySpan;
};
