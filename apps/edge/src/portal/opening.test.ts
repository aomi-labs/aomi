// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { PortalContext } from "./context";
import { opening } from "./opening";

function fixture() {
  const time = Date.parse("2026-12-18T13:32:00Z");
  const items = [
    { symbol: "ETH", topic: "Markets", question: "What moved ETH?" },
    { symbol: "BTC", topic: "Risk", question: "How volatile is BTC?" },
    { symbol: "ETH", topic: "Fees", question: "How does ETH gas work?" },
    { symbol: "BTC", topic: "Portfolio", question: "How much BTC do I hold?" },
  ];
  const run = vi.fn(async () => ({
    response: JSON.stringify({
      headline: "What are you curious about today?",
      suggestions: [
        { ...items[0], context: "unverified", source: "spoofed" },
        ...items,
        { symbol: "ETH", topic: "Swap", question: "Send my ETH?" },
        { symbol: "ETH", topic: "Read", question: "https://example.com?" },
        { symbol: "ETH", topic: "Fees", question: "How does BTC work?" },
        { symbol: "SOL", topic: "Markets", question: "What moved SOL?" },
      ],
    }),
  }));
  const fetchImpl = vi.fn(async (_: Request) =>
    Response.json([
      {
        symbol: "eth",
        price_change_percentage_24h: 1.247,
        last_updated: new Date(time).toISOString(),
      },
      {
        symbol: "btc",
        price_change_percentage_24h: -2,
        last_updated: new Date(time - 60000).toISOString(),
      },
    ]),
  );
  const ctx = {
    now: () => time,
    portalOrigin: "https://portal.example",
    env: { AI: { run } },
    fetchImpl,
  } as unknown as PortalContext;
  const req = new Request(
    "https://portal.example/api/onboarding?wallet=private",
    { headers: { cookie: "secret" } },
  );
  return { ctx, req, run, fetchImpl, items };
}

describe("public openings", () => {
  it("deducts generation time from the cache lifetime", async () => {
    const { ctx, req } = fixture();
    const start = ctx.now();
    const now = vi.fn(() => start + 5100).mockReturnValueOnce(start);
    const res = await opening(req, { ...ctx, now });
    expect(res.headers.get("cache-control")).toContain("max-age=894");
  });

  it("sends public data only and caches the exact visible questions", async () => {
    const { ctx, req, run, fetchImpl, items } = fixture();
    const res = await opening(req, ctx);
    expect(res.headers.get("cache-control")).toContain("max-age=900");
    expect(fetchImpl.mock.calls[0]![0].headers.has("cookie")).toBe(false);
    expect(JSON.stringify(run.mock.calls)).not.toContain("wallet=private");
    const { headline, suggestions } = await res.json();
    expect(headline).toBe("What are you curious about today?");
    expect(suggestions).toEqual(
      items.map(({ question, topic, symbol }) => ({
        label: question,
        prompt: question,
        topic,
        context: symbol === "ETH" ? "ETH +1.25% · 24h" : "BTC -2.00% · 24h",
        source:
          symbol === "ETH" ? "CoinGecko · 13:32 UTC" : "CoinGecko · 13:31 UTC",
      })),
    );
  });

  it("falls back when too few valid questions remain for rotation", async () => {
    const { ctx, req, run, items } = fixture();
    run.mockResolvedValue({
      response: JSON.stringify({
        headline: "What would you like to explore?",
        suggestions: items.slice(0, 3),
      }),
    });
    const res = await opening(req, ctx);
    expect(res.status).toBe(503);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("does not generate from stale data or on a throttled miss", async () => {
    const { ctx, req, run, fetchImpl } = fixture();
    const stale = ctx.now() + 901000;
    ctx.now = () => stale;
    expect((await opening(req, ctx)).status).toBe(503);
    ctx.env.OPENING_LIMIT = { limit: async () => ({ success: false }) };
    expect((await opening(req, ctx)).status).toBe(503);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(run).not.toHaveBeenCalled();
  });
});

it("shares the cached batch across visitors without forwarding cookies or query parameters", async () => {
  const { ctx, req, run } = fixture();
  const stored = new Map<string, Response>();
  vi.stubGlobal("caches", {
    default: {
      match: async (key: Request) => stored.get(key.url)?.clone(),
      put: async (key: Request, value: Response) => {
        stored.set(key.url, value);
      },
    },
  });
  try {
    const first = await opening(req, ctx);
    const second = await opening(
      new Request("https://portal.example/api/onboarding?refresh=1", {
        headers: { cookie: "other" },
      }),
      ctx,
    );
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual(await first.json());
    expect(run).toHaveBeenCalledTimes(1);
    expect([...stored.keys()]).toEqual([
      "https://portal.example/api/onboarding",
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});
