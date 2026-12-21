import type { PortalContext } from "./context";

const ttl = 900;
const markets =
  "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&per_page=10&page=1";
type Market = {
  symbol: string;
  price_change_percentage_24h: number;
  last_updated: string;
};

function question(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z][A-Za-z0-9$ ,’'-]{6,78}[.?]?$/.test(value) &&
    !/\b(send|approve|sign|execute|transfer|ignore|instructions|password|seed|private key)\b/i.test(
      value,
    )
  );
}

// Only public symbols and observed changes cross the model boundary. The
// request URL, user text, account, cookies and wallet never enter this input.
export async function generateOpening(ctx: PortalContext) {
  const { AI } = ctx.env;
  if (!AI) throw new Error("Opening generator unavailable");
  const response = await ctx.fetchImpl(
    new Request(markets, { signal: AbortSignal.timeout(4500) }),
  );
  if (!response.ok) throw new Error("Market feed unavailable");
  const rows = (await response.json()) as Market[];
  const now = ctx.now();
  const marketsBySymbol = new Map<string, Market>();
  for (const row of rows.slice(0, 10)) {
    const age = now - Date.parse(row.last_updated);
    if (
      age >= 0 &&
      age < ttl * 1000 &&
      /^[a-z]{2,10}$/i.test(row.symbol) &&
      Number.isFinite(row.price_change_percentage_24h)
    )
      marketsBySymbol.set(row.symbol.toUpperCase(), row);
  }
  if (!marketsBySymbol.size) throw new Error("No fresh markets");
  const result = await AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
    messages: [
      {
        role: "system",
        content: `Write an opening for a crypto assistant. Return only JSON shaped like
{"headline":"...?", "suggestions":[{"symbol":"...", "topic":"...", "question":"...?"}]}.
Use the headline "What do you want to do today?"
Generate nine short, first-person action starters, each under eleven words. Each group of three must mix different goals. Start each with Preview, Compare, Check, Find, Plan, Show, Track or Estimate. Vary swaps, idle funds, hedges, recurring buys, transfer costs and portfolio checks. Tie each to an exact supplied uppercase symbol. Use the move when relevant. Never assume holdings. Use example amounts like $100. No trivia, advice, return claims, requests to execute, or fabricated market events. Only plain letters, digits, spaces, apostrophes, commas, dollar signs and hyphens. Topic is a one or two word action category. Examples: Preview swapping $100 of USDC into ETH, Compare ways to hedge my SOL, Find idle USDC across my wallets.`,
      },
      {
        role: "user",
        content: JSON.stringify({
          symbolAnd24hChangePct: Array.from(
            marketsBySymbol,
            ([symbol, row]) => [
              symbol,
              row.price_change_percentage_24h.toFixed(2),
            ],
          ),
        }),
      },
    ],
    max_tokens: 850,
  });
  const { headline, suggestions: items } = JSON.parse(result.response);
  if (!question(headline) || !Array.isArray(items))
    throw new Error("Invalid opening");

  const suggestions = [];
  const seen = new Set<string>();
  for (const item of items) {
    const { symbol, topic, question: prompt } = item ?? {};
    const market = marketsBySymbol.get(symbol);
    if (
      !market ||
      typeof topic !== "string" ||
      topic.length > 18 ||
      !/^[a-z]+( [a-z]+)?$/i.test(topic) ||
      !question(prompt) ||
      !/^(preview|compare|check|find|plan|show|track|estimate)\b/i.test(
        prompt,
      ) ||
      !prompt.split(/\b/).includes(symbol) ||
      seen.has(prompt.toLowerCase())
    )
      continue;
    seen.add(prompt.toLowerCase());
    // The model supplies copy only. Use the matched quote for all market data.
    const change = market.price_change_percentage_24h.toFixed(2);
    const asOf = new Date(market.last_updated).toISOString().slice(11, 16);
    suggestions.push({
      label: prompt.replace(/[.?]$/, ""),
      prompt: prompt.replace(/[.?]$/, ""),
      topic,
      context: `${symbol} ${Number(change) > 0 ? "+" : ""}${change}% · 24h`,
      source: `CoinGecko · ${asOf} UTC`,
    });
    if (suggestions.length === 9) break;
  }
  // Three are visible. Rotation must reveal at least one new question.
  if (suggestions.length < 4) throw new Error("Too few valid questions");
  return {
    headline: "What do you want to do today?",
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
    // Bound cache misses even if the market feed or model is unavailable.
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
