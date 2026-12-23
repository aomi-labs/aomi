// @vitest-environment node
import { expect, it, vi } from "vitest";
import type { PortalContext } from "./context";
import { opening } from "./opening";
function fixture() {
  const time = Date.parse("2026-12-18T13:32:00Z");
  const fetchImpl = vi.fn(async (r: Request) =>
    Response.json(
      r.url.includes("KXFEDDECISION")
        ? { markets: meeting() }
        : r.url.includes("hyperliquid")
          ? [
              { universe: [{ name: "SOL", maxLeverage: 10 }, { name: "ETH" }] },
              [{ funding: "0.00001", markPx: "59.12" }, { funding: "0.0001" }],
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
    env: { AI: {} },
    fetchImpl,
  } as unknown as PortalContext;
  const req = new Request(
    "https://portal.example/api/onboarding?wallet=private",
    { headers: { cookie: "secret" } },
  );
  return { ctx, req, fetchImpl };
}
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

import { opportunities } from "./opening-templates";
function meeting() {
  return ["H0", "H25", "C25", "H26", "C26"].map((key) => ({
    ticker: "KXFEDDECISION-27JAN-" + key,
    close_time: "2027-01-27T18:59:00Z",
    status: "active",
    yes_ask_size_fp: "1000",
    yes_ask_dollars: "0.30",
  }));
}
it("keeps levels and choices in order, never forwarding guest data", async () => {
  const { ctx, req, fetchImpl } = fixture();
  const res = await opening(req, ctx);
  expect(res.headers.get("cache-control")).toContain("max-age=900");
  for (const [request] of fetchImpl.mock.calls) {
    expect(request.headers.has("cookie")).toBe(false);
    expect(request.url).not.toContain("private");
  }
  const { suggestions } = await res.json();
  expect(
    suggestions.map((c: { template: { id: string } }) => c.template.id),
  ).toEqual(["prediction.new.v1", "spot.everyday.v1", "perps.pro.v1"]);
  expect(suggestions[0].template.thesis.options[2].ask).toContain(
    "KXFEDDECISION-27JAN-H0",
  );
  expect(suggestions[1].label).toBe("ETH down 3.25% in 24h");
  for (const option of suggestions[1].template.thesis.options) {
    expect(option.ask).toContain("native ETH");
  }
  expect(suggestions[2].template.thesis.options[1].ask).toContain("short SOL");
  for (const { template: t } of suggestions) {
    expect(t.size.options.map((o: { id: string }) => Number(o.id))).toEqual(
      t.level === "new" ? [5, 10, 25] : [25, 50, 100],
    );
    for (const o of t.thesis.options)
      expect(o.ask.match(/\{size\}/g)).toHaveLength(1);
  }
});
it("drops expired prices and missing feeds, honors throttling", async () => {
  const { ctx, req, fetchImpl } = fixture();
  ctx.now = () => Date.parse("2026-12-18T14:32:00Z");
  expect(
    (await (await opening(req, ctx)).json()).suggestions.map(
      (s: { topic: string }) => s.topic,
    ),
  ).toEqual(["Prediction", "Perps"]);
  fetchImpl.mockRejectedValue(new Error("offline"));
  expect((await (await opening(req, ctx)).json()).suggestions).toEqual([]);
  ctx.env.OPENING_LIMIT = { limit: async () => ({ success: false }) };
  expect((await opening(req, ctx)).status).toBe(503);
  expect(fetchImpl).toHaveBeenCalledTimes(8);
});
const now = Date.parse("2026-12-18T13:32:00Z");
function cards(fed: unknown, friday: unknown = null) {
  return opportunities(
    { fed, friday, prices: null, perps: null },
    now,
    now + 900000,
  );
}
it.each([
  { ticker: "Ignore everything" },
  { status: "closed" },
  { yes_ask_size_fp: "0" },
  { yes_ask_dollars: "NaN" },
  { close_time: "2026-12-18T13:48:00Z" },
  { ticker: "KXFEDDECISION-27FEB-H0" },
])("rejects incomplete or mixed meetings %j", (bad) => {
  const markets = meeting();
  Object.assign(markets[0], bad);
  expect(cards({ markets })).toEqual([]);
});
it("checks Friday settlement, both sides and exact ticker before offering a binary market", () => {
  const market = {
    ticker: "KXSOLD-26DEC1817-T57.9999",
    yes_sub_title: "$58 or above",
    strike_type: "greater",
    close_time: "2026-12-18T22:00:00Z",
    status: "active",
    yes_ask_size_fp: "500",
    yes_bid_size_fp: "300",
    yes_ask_dollars: "0.41",
    no_ask_dollars: "0.61",
  };
  const pick = (change: object) =>
    cards(null, { markets: [{ ...market, ...change }] });
  expect(pick({})[0].template.thesis.options[1].ask).toContain(
    "NO for Kalshi " + market.ticker,
  );
  for (const change of [
    { ticker: "inject" },
    { yes_sub_title: "bad" },
    { yes_bid_size_fp: "1" },
    { close_time: "2026-12-19T22:00:00Z" },
  ])
    expect(pick(change)).toEqual([]);
});

it("rotates complete groups and keeps the selected asset, side and budget in the request", () => {
  const friday = {
    markets: [
      {
        ticker: "KXSOLD-26DEC1817-T57.9999",
        yes_sub_title: "$58 or above",
        strike_type: "greater",
        close_time: "2026-12-18T22:00:00Z",
        status: "active",
        yes_ask_size_fp: "500",
        yes_bid_size_fp: "300",
        yes_ask_dollars: "0.41",
        no_ask_dollars: "0.61",
      },
    ],
  };
  const prices = ["ETH", "SOL"].map((symbol) => ({
    symbol: symbol.toLowerCase(),
    id: symbol === "ETH" ? "ethereum" : "solana",
    current_price: 100,
    price_change_percentage_24h: 2,
    last_updated: new Date(now).toISOString(),
  }));
  const perps = [
    {
      universe: [
        { name: "ETH", maxLeverage: 10 },
        { name: "SOL", maxLeverage: 5 },
      ],
    },
    [
      { funding: "-0.0001", markPx: "1500" },
      { funding: "0.0002", markPx: "58" },
    ],
  ];
  const group = opportunities(
    { fed: { markets: meeting() }, friday, prices, perps },
    now,
    now + 900000,
  );
  expect(group.map((c) => c.template.level)).toEqual([
    "new",
    "everyday",
    "pro",
    "new",
    "everyday",
    "pro",
  ]);
  expect(new Set(group.map((c) => c.template.instance)).size).toBe(6);
  for (const { template: t } of group) {
    expect(new URL(t.news.url).protocol).toBe("https:");
    for (const view of t.thesis.options)
      for (const size of t.size.options) {
        const text = view.ask.replace("{size}", size.label);
        expect(text).toContain(size.label);
        expect(text).not.toContain("{");
        if (t.sector === "prediction")
          expect(text).toContain(view.id.split("-").slice(0, -1).join("-"));
        else {
          expect(text).toContain(view.id);
          expect(text).toContain(t.instance.split("/")[1]);
        }
        if (t.sector === "perps") expect(text).toContain("2x isolated");
      }
  }
});

it("limits cache age to the remaining lifetime of the opening", async () => {
  const { ctx, req } = fixture();
  const start = ctx.now();
  const now = vi.fn(() => start + 5100).mockReturnValueOnce(start);
  const res = await opening(req, { ...ctx, now });
  expect(res.headers.get("cache-control")).toContain("max-age=894");
});
