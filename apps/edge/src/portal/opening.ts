import type { PortalContext } from "./context";

const ttl = 900;
const markets =
  "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&per_page=10&page=1";
type Market = {
  symbol: string;
  price_change_percentage_24h: number;
  last_updated: string;
};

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
  const facts = rows
    .filter((row) => {
      const age = now - Date.parse(row.last_updated);
      return (
        age >= 0 &&
        age < ttl * 1000 &&
        /^[a-z0-9]{2,10}$/i.test(row.symbol) &&
        Number.isFinite(row.price_change_percentage_24h)
      );
    })
    .slice(0, 10)
    .map((row) => [
      row.symbol.toUpperCase(),
      row.price_change_percentage_24h.toFixed(2),
    ]);
  if (!facts.length) throw new Error("No fresh markets");
  const result = await AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
    messages: [
      {
        role: "system",
        content:
          "Generate six distinct, short, first-person exploratory questions to start a conversation with a crypto assistant. Include timely market questions using the supplied symbols, and practical beginner and advanced questions about onchain activity. Each should stand alone. Read-only questions only. No claims, figures, predictions, advice, URLs, markup, transactions or instructions. Return only a JSON array of six strings ending in question marks.",
      },
      {
        role: "user",
        content: JSON.stringify({ symbolAnd24hChangePct: facts }),
      },
    ],
    max_tokens: 400,
  });
  const items: unknown = JSON.parse(result.response);
  if (!Array.isArray(items)) throw new Error("Invalid suggestions");
  // The text the visitor sees is exactly the text submitted, never a hidden instruction.
  const suggestions = [
    ...new Set(
      items.filter(
        (item): item is string =>
          typeof item === "string" &&
          /^[A-Za-z][A-Za-z ,’'-]{6,88}\?$/.test(item) &&
          !/\b(send|approve|sign|execute|transfer|ignore|instructions|password|seed|private key)\b/i.test(
            item,
          ),
      ),
    ),
  ]
    .slice(0, 6)
    .map((prompt) => ({ label: prompt, prompt }));
  // Three are visible. Rotation must reveal at least one new question.
  if (suggestions.length < 4) throw new Error("Too few valid questions");
  return {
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
