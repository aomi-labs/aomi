import type {
  PortfolioChain,
  PortfolioInventory,
  PortfolioInventoryQuery,
  PortfolioLeg,
  PortfolioPosition,
  PortfolioPrice,
  PortfolioResponse,
  PortfolioToken,
  PortfolioWallet,
  PriceHistoryResponse,
  PriceHistorySpan,
} from "@aomi-labs/client";
import type { PortfolioWalletInfo } from "@aomi-labs/client/trace";

/**
 * Deterministic synthetic portfolio fixture for the isolated dev preview at
 * /dev/portfolio-preview. No real wallet data, login, or network requests.
 *
 * The example includes net Jupiter Lend equity, idle Hyperliquid funds,
 * Robinhood USDG and Solana Token-2022 balances.
 */

const UPDATED_AT = 1796734200;
const OBSERVED_AT = 1796733960;

const ETHEREUM = "eip155:1";
const ARBITRUM = "eip155:42161";
const ROBINHOOD = "eip155:4663";
const HYPER = "Hyperliquid";
const BASE = "eip155:8453";
const OPTIMISM = "eip155:10";
const SOLANA = "solana:mainnet-beta";

const METAMASK_EVM = "0x1111111111111111111111111111111111111111";
const METAMASK_SOL = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const RABBY_EVM = "0x2222222222222222222222222222222222222222";
const PHANTOM_SOL = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const YIELD_AGENT_EVM = "0x3333333333333333333333333333333333333333";
const DOTTIE_SOL = "7HXf7xqR5ZjJrW6ipUuAksdwKfMf6WxbUjWsnShL9z74";
const WATCH_EVM_1 = "0x5555555555555555555555555555555555555555";
const WATCH_EVM_2 = "0x6666666666666666666666666666666666666666";
const WATCH_SOL_3 = "4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T";

export const PREVIEW_PACKAGE_NAMES: ReadonlyMap<string, string> = new Map([
  ["aave", "Aave V3"],
  ["fluid", "Fluid"],
  ["orca", "Orca Whirlpool"],
  ["jupiter-lend", "Jupiter Lend"],
]);

export const PREVIEW_WALLETS: PortfolioWalletInfo[] = [
  {
    id: "preview:metamask",
    walletIds: ["w_preview_metamask_evm", "w_preview_metamask_sol"],
    name: "MetaMask",
    brand: "MetaMask",
    agent: false,
    addresses: [METAMASK_EVM, METAMASK_SOL],
    controlled: [METAMASK_EVM, METAMASK_SOL],
  },
  {
    id: "preview:rabby",
    walletIds: ["w_preview_rabby"],
    name: "Rabby",
    brand: "Rabby",
    agent: false,
    addresses: [RABBY_EVM],
    controlled: [RABBY_EVM],
  },
  {
    id: "preview:phantom",
    walletIds: ["w_preview_phantom"],
    name: "Phantom",
    brand: "Phantom",
    agent: false,
    addresses: [PHANTOM_SOL],
    controlled: [PHANTOM_SOL],
  },
  {
    id: "preview:yield-agent",
    walletIds: ["w_preview_yield_agent"],
    name: "Hoodit",
    brand: "Agent wallet",
    agent: true,
    addresses: [YIELD_AGENT_EVM],
    controlled: [YIELD_AGENT_EVM],
  },
  {
    id: "preview:rebalance-agent",
    walletIds: ["w_preview_rebalance_agent"],
    name: "Sol Dottie",
    brand: "Agent wallet",
    agent: true,
    addresses: [DOTTIE_SOL],
    controlled: [DOTTIE_SOL],
  },
  {
    id: `watch:${WATCH_EVM_1}`,
    name: "Banana",
    addresses: [WATCH_EVM_1],
    controlled: [],
  },
  {
    id: `watch:${WATCH_EVM_2}`,
    addresses: [WATCH_EVM_2],
    controlled: [],
  },
  {
    id: `watch:${WATCH_SOL_3}`,
    name: "Apple",
    addresses: [WATCH_SOL_3],
    controlled: [],
  },
];

function makePrice(usd: number, change_24h: number | null): PortfolioPrice {
  return {
    usd,
    change_24h,
    source: "defillama",
    basis: "market",
    observed_at: OBSERVED_AT,
  };
}

function makeChain(
  chain: string,
  opts?: {
    note?: string;
    unverified_count?: number;
    suspected_spam_count?: number;
    hidden_count?: number;
  },
): PortfolioChain {
  return {
    chain,
    coverage: opts?.note ? "partial" : "full",
    note: opts?.note ?? null,
    block: null,
    pages: 1,
    from: "read",
    updated_at: UPDATED_AT,
    stage: "done",
    packages: [],
    unverified_count: opts?.unverified_count ?? 0,
    suspected_spam_count: opts?.suspected_spam_count ?? 0,
    hidden_count: opts?.hidden_count ?? 0,
  };
}

function makeToken(params: {
  chain: string;
  symbol: string;
  name: string;
  address: string;
  decimals: number;
  raw: string;
  usd: number;
  quote: number;
  change: number;
}): PortfolioToken {
  const group = params.symbol.toLowerCase();
  return {
    chain: params.chain,
    symbol: params.symbol,
    name: params.name,
    address: params.address,
    decimals: params.decimals,
    group,
    raw: params.raw,
    amount: Number(`${params.raw}e-${params.decimals}`),
    usd: params.usd,
    price: makePrice(params.quote, params.change),
    icon: null,
    updated_at: UPDATED_AT,
  };
}

function makeLeg(
  role: string,
  symbol: string,
  asset: string,
  decimals: number,
  raw: string,
  usd: number | null,
  quote: number | null,
): PortfolioLeg {
  return {
    role,
    symbol,
    asset,
    decimals,
    raw,
    amount: Number(`${raw}e-${decimals}`),
    usd,
    price: quote === null ? null : makePrice(quote, null),
    sign: role === "held" ? 0 : role === "borrowed" ? -1 : 1,
    icon: null,
  };
}

const AAVE_WETH_POSITION: PortfolioPosition = {
  key: `${ETHEREUM}/0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2/${METAMASK_EVM}`,
  package: "aave",
  name: "Aave V3",
  part: null,
  icon: "glyph:package",
  contract: "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2",
  id: null,
  chain: ETHEREUM,
  kind: "lending",
  reader: "aave-v3-lending",
  basis: "market",
  source: "chain",
  block: null,
  usd: 10.73,
  known_usd: 10.73,
  updated_at: UPDATED_AT,
  health: { debt: false, debt_to_supply: null, factor: null },
  legs: [
    makeLeg(
      "supplied",
      "WETH",
      "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2",
      18,
      "3353125000000000",
      10.73,
      3200,
    ),
    makeLeg(
      "held",
      "aEthWETH",
      "0x4d5f47fa6a74757f35c14fd3a6ef8e3c9bc514e8",
      18,
      "3353125000000000",
      null,
      null,
    ),
  ],
};

const FLUID_USDC_POSITION: PortfolioPosition = {
  key: `${ARBITRUM}/0x1a996cb54bb95462040408c06122d45d6cdb6096/${YIELD_AGENT_EVM}`,
  package: "fluid",
  name: "Fluid",
  part: null,
  icon: "glyph:package",
  contract: "0x1a996cb54bb95462040408c06122d45d6cdb6096",
  id: null,
  chain: ARBITRUM,
  kind: "lending",
  reader: "fluid-lending",
  basis: "market",
  source: "chain",
  block: null,
  usd: 5.01,
  known_usd: 5.01,
  updated_at: UPDATED_AT,
  health: { debt: false, debt_to_supply: null, factor: null },
  legs: [
    makeLeg(
      "supplied",
      "USDC",
      "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
      6,
      "5010000",
      5.01,
      1,
    ),
  ],
};

const JUPITER_POSITION: PortfolioPosition = {
  ...FLUID_USDC_POSITION,
  key: "preview:jupiter:8:9870",
  name: "Jupiter Lend",
  package: "jupiter-lend",
  contract: "jupr81YtYssSyPt8jbnGuiWon5f6x9TcDEFxYe3Bdzi",
  chain: SOLANA,
  reader: "jupiter-lend",
  id: "9870",
  usd: 150.92,
  known_usd: 150.92,
  health: { debt: true, debt_to_supply: 72.05 / 222.97, factor: null },
  legs: [
    makeLeg(
      "supplied",
      "JLP",
      "27G8MtK7VtTcCHkpASEwReAvoP6rMGa9pYf6LZrFxgdT",
      6,
      "67088859",
      222.97,
      3.32351,
    ),
    makeLeg(
      "borrowed",
      "USDC",
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      6,
      "72050000",
      72.05,
      1,
    ),
  ],
};
const ORCA_POSITION: PortfolioPosition = {
  ...JUPITER_POSITION,
  key: "preview:orca:sol-usdc",
  name: "Orca Whirlpool",
  package: "orca",
  reader: "whirlpool",
  contract: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWB",
  id: "fixture-pool",
  kind: "concentrated",
  health: null,
  usd: 1232.55,
  known_usd: 1232.55,
  legs: [
    makeLeg(
      "underlying",
      "SOL",
      "So11111111111111111111111111111111111111112",
      9,
      "10185000000",
      621.29,
      61,
    ),
    makeLeg(
      "underlying",
      "USDC",
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      6,
      "599147000",
      599.14,
      1,
    ),
    makeLeg(
      "fees",
      "SOL",
      "So11111111111111111111111111111111111111112",
      9,
      "120000000",
      7.32,
      61,
    ),
    makeLeg(
      "fees",
      "USDC",
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      6,
      "4800000",
      4.8,
      1,
    ),
  ],
};
function cash(
  chain: string,
  symbol: string,
  name: string,
  address: string,
  raw: string,
) {
  return makeToken({
    chain,
    symbol,
    name,
    address,
    raw,
    decimals: 6,
    usd: Math.round(Number(raw) / 10000) / 100,
    quote: 1,
    change: 0,
  });
}

const SPAM_TOKEN: PortfolioToken = {
  chain: ETHEREUM,
  address: "0xdead000000000000000000000000000000000001",
  symbol: "CLAIM-REWARD",
  name: "ClaimReward.xyz",
  group: `${ETHEREUM}/0xdead000000000000000000000000000000000001`,
  raw: "1000000000000000000000",
  decimals: 18,
  amount: 1000,
  usd: null,
  price: null,
  icon: null,
  updated_at: UPDATED_AT,
};

function makeWallet(params: {
  wallet: string;
  chains: PortfolioChain[];
  valued: PortfolioToken[];
  positions?: PortfolioPosition[];
  suspected_spam?: PortfolioToken[];
  unverified?: PortfolioToken[];
}): PortfolioWallet {
  const positions = params.positions ?? [];
  const packagesMap = new Map<string, PortfolioPosition[]>();
  for (const position of positions) {
    const existing = packagesMap.get(position.package) ?? [];
    existing.push(position);
    packagesMap.set(position.package, existing);
  }
  const tokensTotal = params.valued.reduce((sum, t) => sum + (t.usd ?? 0), 0);
  const positionsTotal = positions.reduce((sum, p) => sum + (p.usd ?? 0), 0);
  return {
    wallet: params.wallet,
    family: params.wallet.startsWith("0x") ? "evm" : "svm",
    chains: params.chains,
    tokens: {
      valued: params.valued,
      unverified: params.unverified ?? [],
      suspected_spam: params.suspected_spam ?? [],
    },
    packages: [...packagesMap.entries()].map(([pkg, pkgPositions]) => ({
      package: pkg,
      name: PREVIEW_PACKAGE_NAMES.get(pkg) ?? pkg,
      positions: pkgPositions,
    })),
    total_usd: Math.round((tokensTotal + positionsTotal) * 100) / 100,
    unpriced: 0,
    unpriced_debt: 0,
    updated_at: UPDATED_AT,
  };
}

export const PREVIEW_PORTFOLIO_RESPONSE: PortfolioResponse = {
  wallets: [
    makeWallet({
      wallet: METAMASK_EVM,
      chains: [makeChain(ETHEREUM, { suspected_spam_count: 1 })],
      valued: [
        makeToken({
          chain: ETHEREUM,
          symbol: "ETH",
          name: "Ether",
          address: "native",
          decimals: 18,
          raw: "106250000000000000",
          usd: 340,
          quote: 3200,
          change: 2.14,
        }),
      ],
      positions: [AAVE_WETH_POSITION],
      suspected_spam: [SPAM_TOKEN],
    }),
    makeWallet({
      wallet: METAMASK_SOL,
      chains: [makeChain(SOLANA)],
      valued: [
        makeToken({
          chain: SOLANA,
          symbol: "SOL",
          name: "Solana",
          address: "native",
          decimals: 9,
          raw: "1000000000",
          usd: 180.5,
          quote: 180.5,
          change: 4.32,
        }),
      ],
    }),
    makeWallet({
      wallet: RABBY_EVM,
      chains: [makeChain(BASE), makeChain(ETHEREUM)],
      valued: [
        makeToken({
          chain: BASE,
          symbol: "USDC",
          name: "USD Coin",
          address: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
          decimals: 6,
          raw: "250000000",
          usd: 250,
          quote: 1,
          change: 0,
        }),
        makeToken({
          chain: ETHEREUM,
          symbol: "LINK",
          name: "ChainLink Token",
          address: "0x514910771af9ca656af840dff83e8264ecf986ca",
          decimals: 18,
          raw: "1250000000000000000",
          usd: 22.5,
          quote: 18,
          change: 1.45,
        }),
      ],
    }),
    makeWallet({
      wallet: PHANTOM_SOL,
      positions: [ORCA_POSITION],
      chains: [makeChain(SOLANA)],
      valued: [
        makeToken({
          chain: SOLANA,
          symbol: "JUP",
          name: "Jupiter",
          address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
          decimals: 6,
          raw: "40171429",
          usd: 42.18,
          quote: 1.05,
          change: 6.12,
        }),
      ],
    }),
    makeWallet({
      wallet: YIELD_AGENT_EVM,
      chains: [
        makeChain(ETHEREUM),
        makeChain(ARBITRUM),
        makeChain(ROBINHOOD),
        makeChain(HYPER),
      ],
      valued: [
        cash(
          ROBINHOOD,
          "USDG",
          "Global Dollar",
          "0x5fc5360d0400a0fd4f2af552add042d716f1d168",
          "50007292",
        ),
        cash(HYPER, "USDC", "Perps cash", "perps", "9855981"),
        makeToken({
          chain: ETHEREUM,
          symbol: "WBTC",
          name: "Wrapped BTC",
          address: "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599",
          decimals: 8,
          raw: "125000",
          usd: 120.25,
          quote: 96200,
          change: -0.85,
        }),
      ],
      positions: [FLUID_USDC_POSITION],
    }),
    makeWallet({
      wallet: DOTTIE_SOL,
      chains: [makeChain(SOLANA)],
      positions: [JUPITER_POSITION],
      valued: [
        makeToken({
          chain: SOLANA,
          name: "Solana",
          symbol: "SOL",
          address: "native",
          decimals: 9,
          raw: "5540166",
          quote: 180.5,
          usd: 1,
          change: 4.32,
        }),
      ],
    }),
    makeWallet({
      wallet: WATCH_EVM_1,
      chains: [
        makeChain(HYPER),
        makeChain(ARBITRUM),
        makeChain(OPTIMISM, {
          note: "Some smaller balances are still indexing",
        }),
      ],
      valued: [
        cash(HYPER, "USDC", "Spot cash", "spot", "20000000"),
        makeToken({
          chain: ARBITRUM,
          symbol: "WETH",
          name: "Wrapped Ether",
          address: "0x82af49447d8a07e3bd95bd0d56f35241523fbab1",
          decimals: 18,
          raw: "20000000000000000",
          usd: 64,
          quote: 3200,
          change: 2.14,
        }),
        makeToken({
          chain: OPTIMISM,
          symbol: "OP",
          name: "Optimism",
          address: "0x4200000000000000000000000000000000000042",
          decimals: 18,
          raw: "8556250000000000000",
          usd: 13.69,
          quote: 1.6,
          change: -3.1,
        }),
      ],
    }),
    makeWallet({
      wallet: WATCH_EVM_2,
      chains: [makeChain(ARBITRUM)],
      valued: [
        cash(
          ARBITRUM,
          "USDT",
          "Tether USD",
          "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9",
          "94000000",
        ),
        makeToken({
          chain: ARBITRUM,
          symbol: "ARB",
          name: "Arbitrum",
          address: "0x912ce59144191c1204e64559fe8253a0e49e6548",
          decimals: 18,
          raw: "40000000000000000000",
          usd: 31.4,
          quote: 0.785,
          change: -1.92,
        }),
      ],
    }),
    makeWallet({
      wallet: WATCH_SOL_3,
      chains: [makeChain(SOLANA)],
      valued: [
        makeToken({
          chain: SOLANA,
          symbol: "PAXG",
          name: "PAX Gold · Token-2022",
          address: "5GgRAEmv8ZxF2PR5hY72Qs5x1bnQ6UK2RbTPoqJ3wSwW",
          decimals: 6,
          raw: "2595",
          quote: 3633.39,
          usd: 9.43,
          change: 0.4,
        }),
        cash(
          SOLANA,
          "USDG",
          "Global Dollar · Token-2022",
          "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
          "80514",
        ),
        makeToken({
          chain: SOLANA,
          symbol: "BONK",
          name: "Bonk",
          address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
          decimals: 5,
          raw: "25000000000",
          usd: 7.5,
          quote: 0.00003,
          change: 8.4,
        }),
      ],
    }),
  ],
};

export function emptyPreviewWallet(wallet: string) {
  return makeWallet({ wallet, chains: [], valued: [] });
}

export function previewInventory(
  query: PortfolioInventoryQuery,
): Promise<PortfolioInventory> {
  if (query.kind === "suspected_spam") {
    return Promise.resolve({
      total: 1,
      rows: [{ token: SPAM_TOKEN, wallet: METAMASK_EVM, choice: null }],
    });
  }
  return Promise.resolve({ total: 0, rows: [] });
}

const SPAN_CONFIG: Record<PriceHistorySpan, { count: number; step: number }> = {
  "7d": { count: 28, step: 6 * 3600 },
  "30d": { count: 30, step: 86400 },
  "1y": { count: 52, step: 7 * 86400 },
};

export function previewPriceHistory(
  asset: string,
  span: PriceHistorySpan,
): Promise<PriceHistoryResponse> {
  const token = PREVIEW_PORTFOLIO_RESPONSE.wallets
    .flatMap((wallet) => wallet.tokens.valued)
    .find((item) => `${item.chain}/${item.address}` === asset);
  const current = token?.price?.usd ?? 1;
  const change = token?.price?.change_24h ?? 0;
  const { count, step } = SPAN_CONFIG[span];
  const points: [number, number][] = Array.from(
    { length: count },
    (_, index) => {
      const progress = index / (count - 1);
      const wave =
        Math.sin(index * 0.8 + asset.length) * 0.025 +
        Math.cos(index * 0.35) * 0.015;
      const drift = (change / 100) * (progress - 1) * 0.8;
      const price = Math.max(
        current * 0.01,
        current * (1 + drift + (index === count - 1 ? 0 : wave)),
      );
      return [UPDATED_AT - (count - 1 - index) * step, price];
    },
  );
  return Promise.resolve({
    asset,
    span,
    points,
    source: "defillama",
    fetched_at: OBSERVED_AT,
  });
}
