// @vitest-environment node
import { expect, it, vi } from "vitest";
import type { PortalContext } from "./context";
import { opening } from "./opening";
function fixture() {
  const time = Date.parse("2026-12-18T13:32:00Z");
  const fetchImpl = vi.fn(async (r: Request) =>
    Response.json(
      r.url.includes("trending")
        ? { coins: [{ item: { symbol: "TEST" } }] }
        : r.url.includes("hyperliquid")
          ? [
              { universe: [{ name: "SOL" }, { name: "ETH" }] },
              [{ openInterest: "300" }, { funding: "0.0001" }],
            ]
          : [
              {
                id: "ethereum",
                symbol: "eth",
                current_price: 1200,
                price_change_percentage_24h: -3.254,
                last_updated: new Date(time).toISOString(),
              },
            ],
    ),
  );
  const ctx = {
    now: () => time,
    portalOrigin: "https://portal.example",
    env: {},
    fetchImpl,
  } as unknown as PortalContext;
  const req = new Request(
    "https://portal.example/api/onboarding?wallet=private",
    { headers: { cookie: "secret" } },
  );
  return { ctx, req, fetchImpl };
}
it("rotates all twelve stories in mixed triples with asset-specific evidence", async () => {
  const { ctx, req, fetchImpl } = fixture();
  const res = await opening(req, ctx);
  expect(res.headers.get("cache-control")).toContain("max-age=900");
  for (const [request] of fetchImpl.mock.calls) {
    expect(request.headers.has("cookie")).toBe(false);
    expect(request.url).not.toContain("private");
  }
  const { suggestions: s } = await res.json();
  expect(s.map((c: { topic: string }) => c.topic)).toEqual([
    "Portfolio",
    "Earn",
    "Hedge",
    "Swap",
    "Prediction",
    "Perps",
    "Token risk",
    "Earnings",
    "Leverage",
    "Recurring",
    "Bridge",
    "Hedge",
    "Swap",
    "Exit",
    "Perps",
  ]);
  expect(new Set(s.map((c: { prompt: string }) => c.prompt)).size).toBe(12);
  expect(s[2].context).toBe("ETH funding 0.0100%");
  expect(s[3].label).toBe("ETH down 3.25% in 24h");
  expect(s[4].context).toBe("SOL");
  expect(s[5].context).toBe("300 SOL OI");
  expect(s[6].prompt).toBe("Is $TEST safe to buy?");
});
it("withholds stale or missing claims and honors throttling", async () => {
  const { ctx, req, fetchImpl } = fixture();
  ctx.now = () => Date.parse("2026-12-18T14:32:00Z");
  expect((await (await opening(req, ctx)).json()).suggestions[3].context).toBe(
    "ETH → USDC",
  );
  fetchImpl.mockRejectedValue(new Error("offline"));
  const cards = (await (await opening(req, ctx)).json()).suggestions;
  expect(cards[6].prompt).toBe("Is this token safe to buy?");
  expect(cards[2].context).toBe("ETH");
  ctx.env.OPENING_LIMIT = { limit: async () => ({ success: false }) };
  expect((await opening(req, ctx)).status).toBe(503);
  expect(fetchImpl).toHaveBeenCalledTimes(8);
});
it("shares the cached batch across visitors without forwarding cookies or query parameters", async () => {
  const { ctx, req, fetchImpl } = fixture();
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
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect([...stored.keys()]).toEqual([
      "https://portal.example/api/onboarding",
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("offers an active, priced Friday contract by ticker and drops a stale one", async () => {
  const { ctx, req, fetchImpl } = fixture();
  const contract = {
    ticker: "KXSOLD-26DEC1817-T57.9999",
    close_time: "2026-12-18T22:00:00Z",
    status: "active",
    strike_type: "greater",
    yes_sub_title: "$58 or above",
    yes_ask_size_fp: "50.00",
    yes_ask_dollars: "0.4100",
  };
  fetchImpl.mockImplementation(async () =>
    Response.json({
      markets: [
        { ...contract, ticker: "inject", yes_ask_dollars: "0.5" },
        contract,
      ],
    }),
  );
  const prediction = async () =>
    (await (await opening(req, ctx)).json()).suggestions[4];
  expect(await prediction()).toMatchObject({
    label: "SOL $58 or above this Friday?",
    prompt: "Preview a YES bet on Kalshi KXSOLD-26DEC1817-T57.9999",
    context: "SOL YES 41¢",
  });
  ctx.now = () => Date.parse("2026-12-18T21:59:00Z");
  expect((await prediction()).prompt).toBe(
    "Find a Friday SOL market I can bet on",
  );
});
