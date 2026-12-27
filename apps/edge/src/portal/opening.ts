import { opportunities } from "./opening-templates";
import type { PortalContext } from "./context";

const ttl = 900;
const gecko = "https://api.coingecko.com/api/v3";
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

export async function generateOpening(ctx: PortalContext) {
  const [prices, fed, perps, markets] = await Promise.all([
    read(
      ctx,
      gecko + "/coins/markets?vs_currency=usd&ids=ethereum,solana",
    ).catch(() => null),
    read(
      ctx,
      "https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXFEDDECISION&status=open&limit=1000",
    ).catch(() => null),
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
  const expiry = now + ttl * 1000;
  return {
    headline: "What’s your take this week?",
    suggestions: opportunities(
      { prices, fed, perps, friday: markets },
      now,
      expiry,
    ),
    generatedAt: new Date(now).toISOString(),
    expiresAt: new Date(expiry).toISOString(),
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
