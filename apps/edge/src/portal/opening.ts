import type { PortalContext } from "./context";

const ttl = 900;
const gecko = "https://api.coingecko.com/api/v3";
type Quote = { context: string; source: string; title?: string };
const stamp = (time: number) =>
  new Date(time).toISOString().slice(11, 16) + " UTC";

// Independent, public inputs. Missing data can remove a claim, never a story.
async function read(
  ctx: PortalContext,
  url: string,
  init?: RequestInit,
): Promise<unknown> {
  const res = await ctx.fetchImpl(
    new Request(url, { ...init, signal: AbortSignal.timeout(4500) }),
  );
  if (!res.ok) throw new Error("Feed unavailable");
  return res.json();
}

type Market = {
  ticker?: unknown;
  close_time?: unknown;
  yes_sub_title?: unknown;
  yes_ask_dollars?: unknown;
  yes_ask_size_fp?: unknown;
  status?: unknown;
  strike_type?: unknown;
};

// Pick a quoted Friday contract, then re-read it by ticker in the chat.
// A point-in-time settlement cannot substantiate a continuous price condition.
function fridayMarket(feed: unknown, now: number) {
  const markets = (feed as { markets?: unknown } | null)?.markets;
  if (!Array.isArray(markets)) return;
  const candidates = markets.flatMap((m: Market | null) => {
    if (
      m?.status !== "active" ||
      m.strike_type !== "greater" ||
      typeof m.ticker !== "string" ||
      !/^KXSOLD-[A-Z0-9]+-T\d+(?:\.\d+)?$/.test(m.ticker) ||
      typeof m.close_time !== "string" ||
      typeof m.yes_sub_title !== "string" ||
      !/^\$\d+(?:\.\d+)? or above$/.test(m.yes_sub_title)
    )
      return [];
    const end = Date.parse(m.close_time);
    const ask = Number(m.yes_ask_dollars);
    const size = Number(m.yes_ask_size_fp);
    if (
      !(end > now + ttl * 1000 && end <= now + 7 * 86400000) ||
      new Date(end).getUTCDay() !== 5 ||
      !(ask > 0 && ask < 1 && Number.isFinite(size) && size >= 1)
    )
      return [];
    return [{ end, ask, ticker: m.ticker, line: m.yes_sub_title }];
  });
  return candidates.sort(
    (a, b) => Math.abs(a.ask - 0.5) - Math.abs(b.ask - 0.5),
  )[0];
}

export async function generateOpening(ctx: PortalContext) {
  const [prices, trends, perps, markets] = await Promise.all([
    read(
      ctx,
      gecko + "/coins/markets?vs_currency=usd&ids=ethereum,solana",
    ).catch(() => null),
    read(ctx, gecko + "/search/trending").catch(() => null),
    read(ctx, "https://api.hyperliquid.xyz/info", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "metaAndAssetCtxs" }),
    }).catch(() => null),
    read(
      ctx,
      "https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXSOLD&status=open&limit=1000",
    ).catch(() => null),
  ]);
  const now = ctx.now();
  function price(id: string, symbol: string): Quote | undefined {
    const row =
      Array.isArray(prices) &&
      prices.find((r) => r?.id === id && r.symbol === symbol.toLowerCase());
    const time = Date.parse(row?.last_updated);
    const pct = row?.price_change_percentage_24h;
    if (
      !(
        time <= now &&
        now - time < ttl * 1000 &&
        Number.isFinite(pct) &&
        Number.isFinite(row.current_price) &&
        row.current_price > 0
      )
    )
      return;
    return {
      context: symbol + " $" + row.current_price.toFixed(2),
      source: "CoinGecko · " + stamp(time),
      title:
        symbol +
        " " +
        (pct < 0 ? "down " : "up ") +
        Math.abs(pct).toFixed(2) +
        "% in 24h",
    };
  }
  function perp(
    symbol: string,
    field: "funding" | "openInterest",
  ): Quote | undefined {
    if (
      !Array.isArray(perps) ||
      !Array.isArray(perps[0]?.universe) ||
      !Array.isArray(perps[1])
    )
      return;
    const index = perps[0].universe.findIndex(
      (asset: { name?: string }) => asset?.name === symbol,
    );
    const raw = perps[1][index]?.[field];
    if (typeof raw !== "string" || !raw.trim() || !Number.isFinite(Number(raw)))
      return;
    const value = Number(raw);
    return {
      context:
        field === "funding"
          ? symbol + " funding " + (value * 100).toFixed(4) + "%"
          : Math.round(value).toLocaleString("en-US") + " " + symbol + " OI",
      source: "Hyperliquid · " + stamp(now),
    };
  }
  const eth = price("ethereum", "ETH"),
    sol = price("solana", "SOL");
  const coins = (trends as { coins?: unknown } | null)?.coins;
  const ticker = Array.isArray(coins) ? coins[0]?.item?.symbol : undefined;
  const token =
    typeof ticker === "string" && /^[A-Z0-9]{2,10}$/.test(ticker)
      ? ticker
      : undefined;
  function card(
    topic: string,
    label: string,
    prompt: string,
    context: string,
    quote?: Quote,
  ) {
    return {
      topic,
      label,
      prompt,
      context: quote?.context ?? context,
      source: quote?.source ?? "Aomi · " + stamp(now),
    };
  }
  const starters = [
    card(
      "Portfolio",
      "Everything you hold, one place",
      "What's in my wallet?",
      "Your wallets",
    ),
    card(
      "Swap",
      eth?.title ?? "From ETH to stablecoins",
      "Swap $100 of ETH into USDC",
      "ETH → USDC",
      eth,
    ),
    card(
      "Token risk",
      token ? "$" + token + " is trending" : "A new coin caught your eye",
      "Is " + (token ? "$" + token : "this token") + " safe to buy?",
      "Token check",
      token
        ? { context: "$" + token, source: "CoinGecko · " + stamp(now) }
        : undefined,
    ),
    card(
      "Recurring",
      sol?.title ?? "A weekly SOL buy",
      "Buy $25 of SOL every Monday",
      "SOL",
      sol,
    ),
  ];
  const friday = fridayMarket(markets, now);
  const everyday = [
    card(
      "Earn",
      "Put idle stablecoins to work",
      "Find idle USDC across my wallets and earn on it",
      "USDC",
    ),
    card(
      "Prediction",
      friday
        ? "SOL " + friday.line + " this Friday?"
        : "A Friday forecast for SOL",
      friday
        ? "Preview a YES bet on Kalshi " + friday.ticker
        : "Find a Friday SOL market I can bet on",
      "SOL",
      friday
        ? {
            context: "SOL YES " + Number((friday.ask * 100).toFixed(2)) + "¢",
            source: "Kalshi · " + stamp(now),
          }
        : sol,
    ),
    card(
      "Earnings",
      "Ahead of NVDA earnings",
      "Play NVDA earnings without getting wrecked",
      "NVDA",
    ),
    card(
      "Bridge",
      "What does moving to Base cost?",
      "Move my USDC from Arbitrum to Base",
      "USDC",
    ),
    card(
      "Exit",
      "A $240 target for SOL",
      "Sell half if SOL hits $240",
      "SOL",
      sol,
    ),
  ];
  const pro = [
    card(
      "Hedge",
      "Hedge an ETH position",
      "Protect my ETH without selling it",
      "ETH",
      perp("ETH", "funding") ?? eth,
    ),
    card(
      "Perps",
      "A leveraged SOL trade",
      "Long SOL 3x with a downside stop",
      "SOL",
      perp("SOL", "openInterest") ?? sol,
    ),
    card(
      "Leverage",
      "An Aave staking loop",
      "Loop wstETH on Aave to 2x",
      "wstETH",
    ),
  ];
  // The client advances by three. Avoid adjacent repeats even at wraparound.
  const suggestions = everyday.flatMap((item, i) => [
    starters[[0, 1, 2, 3, 1][i]!]!,
    item,
    pro[i % pro.length]!,
  ]);
  return {
    headline: "What’s your take this week?",
    suggestions,
    generatedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttl * 1000).toISOString(),
  };
}
export async function opening(request: Request, ctx: PortalContext) {
  if (request.method !== "GET") return new Response(null, { status: 405 });
  const cache = (
    globalThis.caches as (CacheStorage & { default?: Cache }) | undefined
  )?.default;
  const key = new Request(new URL("/api/onboarding", ctx.portalOrigin));
  try {
    const hit = await cache?.match(key);
    if (hit) return hit;
    // Bound cache misses even if the market feed is unavailable.
    const limit = ctx.env.OPENING_LIMIT;
    if (limit && !(await limit.limit({ key: "opening" })).success)
      return new Response(null, { status: 503 });
    const body = await generateOpening(ctx);
    const response = Response.json(body, {
      headers: { "cache-control": "public, max-age=" + ttl },
    });
    await cache?.put(key, response.clone());
    return response;
  } catch {
    return new Response(null, {
      status: 503,
      headers: { "cache-control": "no-store" },
    });
  }
}
