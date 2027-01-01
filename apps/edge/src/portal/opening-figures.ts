import type { PortalContext } from "./context";
import { HOUR } from "./opening-cards";

const KEY = "opening-figures:v1";
/** A figure leaves the page this long after it was read. The cron reads it six
 * times in between, so only a source that stays down loses its lines. */
const FIGURE_AGE = 2 * HOUR;
const TIMEOUT_MS = 20_000;

/** The line under one fixed question, by the id the Portal's list gives it. */
type Figure = { context: string; source: string; validUntil: string };
/** A line is worded late, so one bad value loses only its own line. */
type Line = [id: string, source: string, word: () => string];
type Get = (url: string, body?: object) => Promise<Response>;
type Prices = Record<string, { price?: unknown; timestamp?: unknown }>;

/** The value as a number, when it lies where a true one can. */
function within(value: unknown, low: number, high: number): number {
  const number =
    typeof value === "string" && value.trim() ? Number(value) : value;
  if (typeof number === "number" && number >= low && number <= high)
    return number;
  throw new Error(`${value} is not within ${low} and ${high}`);
}

/** "−2.8%", "−44%", and "0.0%" without a sign when nothing moved. */
function change(value: unknown): string {
  const moved = within(value, -99.9, 2000);
  const size = Math.abs(moved);
  const text = size.toFixed(size < 9.95 ? 1 : 0);
  return `${Number(text) ? (moved < 0 ? "−" : "+") : ""}${text}%`;
}

const LLAMA = "https://coins.llama.fi";
const coins = (...ids: string[]) =>
  ids.map((id) => `coingecko:${id}`).join(",");

/** Prices by CoinGecko id. One that is an hour old is no price. */
async function prices(get: Get, now: number, ...ids: string[]) {
  const response = await get(`${LLAMA}/prices/current/${coins(...ids)}`);
  const { coins: rows } = (await response.json()) as { coins: Prices };
  return (id: string, low: number, high: number) => {
    const row = rows[coins(id)];
    within(row?.timestamp, (now - HOUR) / 1000, Infinity);
    return within(row?.price, low, high);
  };
}

/** How far each coin moved over the last `days`. */
async function moves(get: Get, days: number, ...ids: string[]) {
  const response = await get(
    `${LLAMA}/percentage/${coins(...ids)}?period=${days}d`,
  );
  const body = (await response.json()) as { coins: Record<string, unknown> };
  return (id: string) => change(body.coins[coins(id)]);
}

const AAVE_USDT = "f981a304-bb6c-45b8-b0c5-fd2f515ad23a";
type Pool = { pool: string; apy: unknown; tvlUsd: number; outlier: boolean };

/** Only the stablecoin pools. The list holds 20,000 pools in 13 MB and has no
 * filter, so it is read piece by piece and never held whole. */
async function* stablePools(body: ReadableStream): AsyncGenerator<Pool> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { done, value = "" } = await reader.read();
    const rows = (rest + value).split(/(?<=\}),(?=\{)/);
    rest = done ? "" : rows.pop()!;
    for (const row of rows)
      if (row.includes('"stablecoin":true'))
        yield JSON.parse(
          row.replace(/^\{"status".*?\[(?=\{)/, "").replace(/\]\}\s*$/, ""),
        );
    if (done) return;
  }
}

/** Where the figures come from. None needs a key. A source that fails loses
 * only its own lines. No line gives the plain price of a coin that a story may
 * be about: the story beside it prints an older one. */
const SOURCES: Record<string, (get: Get, now: number) => Promise<Line[]>> = {
  async hyperliquid(get) {
    const response = await get("https://api.hyperliquid.xyz/info", {
      type: "metaAndAssetCtxs",
    });
    const [{ universe }, rows] = (await response.json()) as [
      { universe: { name: string }[] },
      Record<"markPx" | "prevDayPx" | "openInterest", string>[],
    ];
    const coin = (name: string) =>
      rows[universe.findIndex((one) => one.name === name)];
    const day = (name: string) => {
      const { markPx, prevDayPx } = coin(name);
      const before = within(prevDayPx, 1e-9, 1e9);
      return change((within(markPx, 1e-9, 1e9) / before - 1) * 100);
    };
    const bets = (name: string) => {
      const { markPx, openInterest } = coin(name);
      const size = within(Number(openInterest) * Number(markPx), 1e6, 1e12);
      const text = size.toLocaleString("en-US", {
        notation: "compact",
        maximumFractionDigits: size < 999.5e6 ? 0 : 1,
      });
      return `$${text} in open ${name} bets`;
    };
    return [
      ["btc-bets", "Hyperliquid", () => bets("BTC")],
      ["hype-bets", "Hyperliquid", () => bets("HYPE")],
      ["sol-bets", "Hyperliquid", () => bets("SOL")],
      ["eth-day", "Hyperliquid", () => `ETH ${day("ETH")} in a day`],
      [
        "btc-gold-day",
        "Hyperliquid",
        // PAXG is a token for one ounce of gold.
        () => `BTC ${day("BTC")}, gold ${day("PAXG")} in a day`,
      ],
    ];
  },
  async prices(get, now) {
    const price = await prices(get, now, "bitcoin", "ethena-usde", "pax-gold");
    return [
      [
        "btc-100",
        "DefiLlama",
        () => `$100 buys ${(100 / price("bitcoin", 1e3, 1e7)).toFixed(5)} BTC`,
      ],
      [
        "usde",
        "DefiLlama",
        () => `1 USDe is $${price("ethena-usde", 0.2, 2).toFixed(4)}`,
      ],
      [
        "gold",
        // The token's price, close to gold's own but not the same.
        "PAXG token · DefiLlama",
        () =>
          `Gold $${Math.round(price("pax-gold", 500, 5e4)).toLocaleString("en-US")} an ounce`,
      ],
    ];
  },
  async week(get) {
    const moved = await moves(get, 7, "bitcoin");
    return [
      ["btc-week", "DefiLlama", () => `BTC ${moved("bitcoin")} in 7 days`],
    ];
  },
  async month(get) {
    const moved = await moves(get, 30, "bitcoin", "chainlink");
    return [
      [
        "link-month",
        "DefiLlama",
        () => `LINK ${moved("chainlink")} in 30 days`,
      ],
      ["btc-month", "DefiLlama", () => `BTC ${moved("bitcoin")} in 30 days`],
    ];
  },
  async year(get) {
    const moved = await moves(
      get,
      365,
      "bitcoin",
      "ethereum",
      "solana",
      "dogecoin",
    );
    return [
      ["doge-year", "DefiLlama", () => `DOGE ${moved("dogecoin")} in a year`],
      ["sol-year", "DefiLlama", () => `SOL ${moved("solana")} in a year`],
      [
        "btc-eth-year",
        "DefiLlama",
        () => `BTC ${moved("bitcoin")}, ETH ${moved("ethereum")} in a year`,
      ],
    ];
  },
  async pools(get) {
    const { body } = await get("https://yields.llama.fi/pools");
    let usdt: unknown;
    let high = 0;
    for await (const { pool, apy, tvlUsd, outlier } of stablePools(body!)) {
      if (pool === AAVE_USDT) usdt = apy;
      if (!outlier && tvlUsd > 1e7 && Number(apy) > 8) high++;
    }
    return [
      [
        "usdt-rate",
        "DefiLlama",
        () => `USDT earns ${within(usdt, 0.01, 50).toFixed(2)}% a year on Aave`,
      ],
      [
        "high-yields",
        "DefiLlama",
        () => `${within(high, 2, 999)} big dollar pools pay over 8%`,
      ],
    ];
  },
  async lido(get) {
    const response = await get(
      "https://eth-api.lido.fi/v1/protocol/steth/apr/sma",
    );
    // The average of the last seven days, as Lido's own page shows it.
    const { data } = (await response.json()) as { data: { smaApr: unknown } };
    return [
      [
        "staked-eth",
        "Lido",
        () =>
          `Staked ETH earns ${within(data.smaApr, 0.1, 20).toFixed(2)}% a year`,
      ],
    ];
  },
  async ethereum(get, now) {
    const [response, price] = await Promise.all([
      get("https://ethereum-rpc.publicnode.com", {
        jsonrpc: "2.0",
        id: 1,
        method: "eth_gasPrice",
        params: [],
      }),
      prices(get, now, "ethereum"),
    ]);
    const { result } = (await response.json()) as { result: string };
    return [
      [
        "eth-transfer",
        "Ethereum",
        () => {
          // A plain transfer uses 21,000 gas.
          const gas = within(Number(result), 1, 1e14) * 21_000;
          const cost = (gas / 1e18) * price("ethereum", 50, 1e6);
          return cost < 0.01
            ? "A transfer costs under $0.01"
            : `A transfer costs about $${cost.toFixed(2)}`;
        },
      ],
    ];
  },
  async kalshi(get, now) {
    const response = await get(
      "https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXFEDDECISION&status=open&limit=200",
    );
    const { markets } = (await response.json()) as {
      markets: Record<
        "ticker" | "close_time" | "yes_bid_dollars" | "yes_ask_dollars",
        string
      >[];
    };
    // The list holds every meeting for a year and starts with the last one.
    const open = markets.filter(
      ({ close_time }) => Date.parse(close_time) > now,
    );
    const next = Math.min(
      ...open.map(({ close_time }) => Date.parse(close_time)),
    );
    const outcomes = open
      .filter(({ close_time }) => Date.parse(close_time) === next)
      .map(({ ticker, yes_bid_dollars, yes_ask_dollars }) => ({
        // "…-H0" keeps the rate, "…-H25" raises it and "…-C25" cuts it.
        name: /-H0$/.test(ticker)
          ? "hold"
          : /-H\d+$/.test(ticker)
            ? "hike"
            : /-C\d+$/.test(ticker)
              ? "cut"
              : undefined,
        odds: ((Number(yes_bid_dollars) + Number(yes_ask_dollars)) / 2) * 100,
      }))
      .sort((a, b) => b.odds - a.odds);
    return [
      [
        "fed",
        "Kalshi",
        () => {
          const [{ name, odds }] = outcomes;
          if (!name) throw new Error("Unknown outcome");
          const day = new Date(next).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            timeZone: "America/New_York",
          });
          return `${Math.round(within(odds, 20, 99.4))}% odds of a ${name} on ${day}`;
        },
      ],
    ];
  },
};

type Figures = Record<string, Figure>;

/** The stored figures that are still current. */
export async function storedFigures(ctx: PortalContext): Promise<Figures> {
  const figures: Figures = JSON.parse(
    (await ctx.env.EDGE_CACHE?.get(KEY)) ?? "{}",
  );
  return Object.fromEntries(
    Object.entries(figures).filter(
      ([, { validUntil }]) => Date.parse(validUntil) > ctx.now(),
    ),
  );
}

/** The cron's side: reads every source once for everyone. A line that fails
 * keeps its last figure until that one is too old. */
export async function refreshFigures(ctx: PortalContext) {
  const cache = ctx.env.EDGE_CACHE;
  if (!cache) throw new Error("EDGE_CACHE is not bound");
  const now = ctx.now();
  const validUntil = new Date(now + FIGURE_AGE).toISOString();
  const get: Get = async (url, body) => {
    const response = await ctx.fetchImpl(
      new Request(url, {
        method: body ? "POST" : "GET",
        headers: {
          accept: "application/json",
          ...(body && { "content-type": "application/json" }),
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }),
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  };
  const failed = (name: string, error: unknown) =>
    console.warn("edge.onboarding.figure", { name, error: String(error) });
  const fresh: Figures = {};
  await Promise.all(
    Object.entries(SOURCES).map(async ([name, read]) => {
      try {
        for (const [id, source, word] of await read(get, now))
          try {
            fresh[id] = { context: word(), source, validUntil };
          } catch (error) {
            failed(id, error);
          }
      } catch (error) {
        failed(name, error);
      }
    }),
  );
  if (!Object.keys(fresh).length) throw new Error("No figure could be read");
  const kept = await storedFigures(ctx).catch(() => ({}));
  await cache.put(KEY, JSON.stringify({ ...kept, ...fresh }), {
    expirationTtl: FIGURE_AGE / 1000,
  });
}
