import type {
  PortfolioResponse,
  PortfolioToken,
  PortfolioPosition,
  PortfolioLeg,
  PortfolioChain,
  PortfolioWallet,
  PortfolioPrice,
} from "@aomi-labs/client";

// Shared synthetic wallet snapshot. Keep the provider's raw amounts and
// independent USD totals so the UI's calculations can be checked against them.
const updated_at = 1796734200;
const ethereum = "eip155:1",
  arbitrum = "eip155:42161",
  base = "eip155:8453",
  optimism = "eip155:10",
  solana = "solana:mainnet-beta";

function asset(
  symbol: string,
  address: string,
  decimals: number,
  name = symbol,
) {
  return { symbol, address, decimals, name };
}
type Asset = ReturnType<typeof asset>;

const MORPHO = asset(
  "MORPHO",
  "0x58d97b57bb95320f9a05dc918aef65434969c2b2",
  18,
  "Morpho Token",
);
const WETH = asset(
  "WETH",
  "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2",
  18,
  "Wrapped Ether",
);
const USDC = asset(
  "USDC",
  "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
  6,
  "USD Coin",
);
const ENA = asset(
  "ENA",
  "0x57e114b691db790c35207b2e685d4a43181e6061",
  18,
  "Ethena",
);
const ETH = asset("ETH", "native", 18, "Ether");
const LINK = asset(
  "LINK",
  "0x514910771af9ca656af840dff83e8264ecf986ca",
  18,
  "ChainLink Token",
);
const aEthWETH = asset(
  "aEthWETH",
  "0x4d5f47fa6a74757f35c14fd3a6ef8e3c9bc514e8",
  18,
);
const curveGauge = asset(
  "steCRV-gauge",
  "0x182b723a58739a9c974cfdb385ceadb237453c28",
  18,
);
const stETH = asset("stETH", "0xae7ab96520de3a18e5e111b5eaab095312d7fe84", 18);
const baseUSDC = asset(
  "USDC",
  "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  6,
  "USD Coin",
);
const steakUSDC = asset(
  "steakUSDC",
  "0xbeef010f9cb27031ad51e3333f9af9c6b1228183",
  18,
);
const USDT = asset("USDT", "0xdac17f958d2ee523a2206206994597c13d831ec7", 6);
const SOL = asset("SOL", "native", 9);
const solanaUSDC = asset(
  "USDC",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  6,
);
const mSOL = asset("mSOL", "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", 9);

function chain(
  chain: string,
  unverified_count = 0,
  suspected_spam_count = 0,
  note: string | null = null,
): PortfolioChain {
  return {
    chain,
    coverage: note ? "partial" : "full",
    balances_only: false,
    note,
    block: null,
    pages: 1,
    from: "read",
    updated_at,
    stage: "done",
    packages: [],
    hidden_count: 0,
    unverified_count,
    suspected_spam_count,
  };
}

function price(usd: number, change_24h: number | null): PortfolioPrice {
  return {
    usd,
    change_24h,
    source: change_24h === null ? "demo" : "defillama",
    basis: "market",
    observed_at: 1796733960,
  };
}

function token(
  chain: string,
  asset: Asset,
  raw: string,
  usd: number,
  quote: number,
  change: number,
): PortfolioToken {
  const group = asset.symbol.toLowerCase();
  return {
    ...asset,
    chain,
    group,
    raw,
    amount: Number(raw + "e-" + asset.decimals),
    usd,
    price: price(quote, change),
    icon: "token:" + group,
    updated_at,
  };
}

function leg(
  role: string,
  { symbol, address, decimals }: Asset,
  raw: string,
  usd: number | null = null,
  quote?: number,
): PortfolioLeg {
  return {
    role,
    symbol,
    asset: address,
    decimals,
    raw,
    amount: Number(raw + "e-" + decimals),
    usd,
    price: quote === undefined ? null : price(quote, null),
    sign: role === "held" ? 0 : role === "borrowed" ? -1 : 1,
    icon: null,
    state: null,
    request: null,
  };
}

type Position = Pick<
  PortfolioPosition,
  "package" | "contract" | "chain" | "kind" | "reader" | "legs" | "usd"
> & {
  health?: PortfolioPosition["health"];
  id?: string;
  icon?: null;
  packageName?: string;
};

function unlisted(address: string, symbol: string): PortfolioToken {
  return {
    chain: ethereum,
    address,
    symbol,
    group: ethereum + "/" + address,
    raw: "1000000",
    updated_at,
    amount: null,
    name: null,
    decimals: null,
    usd: null,
    price: null,
    icon: null,
  };
}

function wallet(
  wallet: string,
  total_usd: number,
  chains: PortfolioChain[],
  valued: PortfolioToken[],
  positions: Position[],
  hidden?: Pick<PortfolioWallet["tokens"], "unverified" | "suspected_spam">,
): PortfolioWallet {
  return {
    wallet,
    observation: {
      revision: "demo",
      state: "fresh",
      observed_at: updated_at,
      fresh_until: Number.MAX_SAFE_INTEGER,
    },
    total_usd,
    chains,
    family: wallet.startsWith("0x") ? "evm" : "svm",
    updated_at,
    unpriced: 0,
    unpriced_debt: 0,
    tokens: { valued, unverified: [], suspected_spam: [], ...hidden },
    packages: positions.map(({ packageName, ...p }) => ({
      package: p.package,
      name: packageName ?? null,
      positions: [
        {
          key: [p.chain, p.contract, p.id, wallet].filter(Boolean).join("/"),
          name: null,
          id: null,
          part: null,
          icon: "package:" + p.package,
          health: null,
          basis: "market",
          source: "chain",
          known_usd: p.usd ?? 0,
          block: null,
          updated_at,
          ...p,
        },
      ],
    })),
  };
}

export const holdings: PortfolioResponse = {
  revision: "demo",
  wallets: [
    wallet(
      "0x1111111111111111111111111111111111111111",
      31710.58,
      [chain(ethereum, 7, 12), chain(arbitrum)],
      [
        token(ethereum, MORPHO, "1472648096481862483968", 1767.18, 1.2, -3.41),
        token(ethereum, WETH, "1179335149917334272", 1714.97, 1454.18, -1.12),
        token(ethereum, USDC, "216275485", 216.25, 0.9999, 0.0),
        token(ethereum, ENA, "995514381604913152000", 199.1, 0.2, -5.08),
        token(arbitrum, ETH, "96130000000000000", 138.89, 1444.82, -1.02),
        token(ethereum, LINK, "3212738167945420288", 28.91, 9.0, -2.27),
      ],
      [
        {
          chain: ethereum,
          package: "aomi/aave",
          reader: "v3_accounts",
          kind: "lending",
          contract: "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2",
          health: { debt: true, debt_to_supply: 0.2362, factor: 1.62 },
          usd: 5980.85,
          legs: [
            leg(
              "supplied",
              WETH,
              "5385010382261178368",
              7830.77,
              1454.17918335,
            ),
            leg("borrowed", USDC, "1850106320", 1849.92, 0.99989929),
            leg("held", aEthWETH, "5385010382261178368"),
          ],
        },
        {
          chain: ethereum,
          package: "aomi/curve",
          reader: "pool_share",
          kind: "staked",
          contract: "0x182b723a58739a9c974cfdb385ceadb237453c28",
          usd: 16514.56,
          legs: [
            leg("held", curveGauge, "9897786481587986432"),
            leg(
              "underlying",
              ETH,
              "4142613805062749696",
              6024.11,
              1454.18093104,
            ),
            leg(
              "underlying",
              stETH,
              "7213994575019276288",
              10490.45,
              1454.18046699,
            ),
          ],
        },
        {
          chain: ethereum,
          package: "aomi/lido",
          reader: "withdrawal_request",
          kind: "claim",
          contract: "0x889edc2edab5f40e902b864ad4d7ade8e412f9b1",
          usd: 5149.87,
          legs: [
            leg(
              "claimable",
              stETH,
              "998461883617999744",
              1451.94,
              1454.17669299,
            ),
            leg(
              "underlying",
              stETH,
              "2542963961276833792",
              3697.93,
              1454.18104869,
            ),
          ],
        },
      ],
      {
        unverified: [unlisted("0x" + "a".repeat(40), "TEST")],
        suspected_spam: [
          unlisted(
            "0x" + "b".repeat(40),
            "Visit https://example.invalid to claim rewards",
          ),
        ],
      },
    ),
    wallet(
      "0x2222222222222222222222222222222222222222",
      66445.49,
      [chain(base, 24)],
      [
        token(base, baseUSDC, "3000000000", 3000.0, 1.0, 0.0),
        token(base, ETH, "1200000000000000000", 1733.78, 1444.82, -1.02),
      ],
      [
        {
          chain: base,
          package: "aomi/morpho",
          reader: "metamorpho",
          kind: "vault",
          contract: "0xbeef010f9cb27031ad51e3333f9af9c6b1228183",
          usd: 61711.71,
          legs: [
            leg("held", steakUSDC, "55589065706017279442944"),
            leg("underlying", baseUSDC, "61717884254", 61711.71, 0.99989996),
          ],
        },
      ],
    ),
    wallet(
      "0x3333333333333333333333333333333333333333",
      976.13,
      [
        chain(
          ethereum,
          25,
          5,
          "v4 positions need an NFT lookup, not configured",
        ),
        chain(optimism),
      ],
      [
        token(ethereum, ETH, "18181400576204964", 26.44, 1454.18, -1.02),
        token(optimism, ETH, "2100000000000", 0.003, 1444.82, -1.02),
      ],
      [
        {
          chain: ethereum,
          package: "aomi/uniswap",
          reader: "v3_position",
          kind: "concentrated",
          contract: "0xc36442b4a4522e871399cd717abdd847ab11fe88",
          id: "1419047",
          icon: null,
          usd: 949.69,
          legs: [
            leg("underlying", WETH, "357129166066286144", 519.33, 1454.179746),
            leg("underlying", USDT, "429192507", 429.19, 0.99999416),
            leg("fees", WETH, "395741930190795", 0.58, 1465.60158465),
            leg("fees", USDT, "587037", 0.59, 1.00504738),
          ],
        },
      ],
    ),
    wallet(
      "GgBaCs3NCBuZN12kCJgAW63ydqohFkHEdfdEXBPzLHq",
      13012.71,
      [chain(solana)],
      [],
      [
        {
          chain: solana,
          package: "aomi/kamino",
          reader: "obligations",
          kind: "lending",
          contract: "974DiNrLnjS28ZkPVvaKXheN5irg73Amz49atYLQxcyu",
          health: { debt: true, debt_to_supply: 0.5537, factor: null },
          usd: 3224.23,
          legs: [
            leg("supplied", SOL, "120357616088", 7223.86, 60.01996579),
            leg("borrowed", solanaUSDC, "4000030729", 3999.63, 0.99989982),
          ],
        },
        {
          chain: solana,
          package: "demo/marinade",
          reader: "demo_receipt",
          kind: "receipt",
          contract: "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",
          icon: null,
          usd: 9788.48,
          packageName: "Marinade (demo)",
          legs: [
            leg("held", mSOL, "114635750172"),
            leg("underlying", SOL, "163086950565", 9788.48, 60.02000752),
          ],
        },
      ],
    ),
  ],
};
