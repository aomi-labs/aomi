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
    /^[A-Za-z][A-Za-z ,’'-]{6,78}\?$/.test(value) &&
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
The headline is a warm open question inviting the visitor to share their interests in under ten words.
Write six distinct read-only questions using different supplied uppercase symbols, one symbol per question. Include the exact symbol in each question. Keep topics to one or two words. Vary practical intents from everyday wallet needs to deeper market analysis. Make the first three especially diverse.
Use plain language. Each question must stand alone in under twelve words. Use only letters, spaces, apostrophes, commas, hyphens and a final question mark. No claims, figures, predictions, advice, URLs, markup, transactions or instructions.`,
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
    max_tokens: 500,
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
      !prompt.split(/\b/).includes(symbol) ||
      seen.has(prompt.toLowerCase())
    )
      continue;
    seen.add(prompt.toLowerCase());
    // The model supplies copy only. Use the matched quote for all market data.
    const change = market.price_change_percentage_24h.toFixed(2);
    const asOf = new Date(market.last_updated).toISOString().slice(11, 16);
    suggestions.push({
      label: prompt,
      prompt,
      topic,
      context: `${symbol} ${Number(change) > 0 ? "+" : ""}${change}% · 24h`,
      source: `CoinGecko · ${asOf} UTC`,
    });
    if (suggestions.length === 6) break;
  }
  // Three are visible. Rotation must reveal at least one new question.
  if (suggestions.length < 4) throw new Error("Too few valid questions");
  return {
    headline,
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
    const remaining = Math.floor(
      (Date.parse(body.expiresAt) - ctx.now()) / 1000,
    );
    if (remaining <= 0) throw new Error("Opening expired during generation");
    const response = Response.json(body, {
      headers: {
        "cache-control": "public, max-age=" + Math.min(ttl, remaining),
      },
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
