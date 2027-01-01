// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PortalContext } from "./context";
import { handleScheduled } from "../handler";
import { opening } from "./opening";
import { refreshFigures } from "./opening-figures";

const MINUTE = 60_000;
const START = Date.parse("2027-01-01T13:00:00Z");

beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

const perp = (markPx: string, prevDayPx: string, openInterest: string) => ({
  markPx,
  prevDayPx,
  openInterest,
});
const market = (
  ticker: string,
  close_time: string,
  bid: string,
  ask: string,
) => ({
  ticker: `KXFEDDECISION-${ticker}`,
  close_time,
  yes_bid_dollars: bid,
  yes_ask_dollars: ask,
});
const pool = (row: object) => ({
  chain: "Ethereum",
  pool: "other",
  apy: 9,
  tvlUsd: 2e7,
  stablecoin: true,
  outlier: false,
  predictions: { predictedClass: null },
  ...row,
});

/** What every source answers, by a part of its address. */
const answers = (now: number): Record<string, unknown> => ({
  hyperliquid: [
    {
      universe: ["BTC", "ETH", "SOL", "HYPE", "PAXG"].map((name) => ({ name })),
    },
    [
      perp("50000", "51450", "55000"),
      perp("1600", "1600.1", "1"),
      perp("61", "60", "4950000"),
      perp("72", "71", "18000000"),
      perp("3555", "3551", "1"),
    ],
  ],
  "prices/current": {
    coins: Object.fromEntries(
      [
        ["bitcoin", 49_500],
        ["ethereum", 1600],
        ["ethena-usde", 0.99936],
        ["pax-gold", 3552.3],
      ].map(([id, price]) => [
        `coingecko:${id}`,
        { price, timestamp: now / 1000 },
      ]),
    ),
  },
  "period=7d": { coins: { "coingecko:bitcoin": 1.06 } },
  "period=30d": {
    coins: { "coingecko:bitcoin": -17.18, "coingecko:chainlink": -9.96 },
  },
  "period=365d": {
    coins: {
      "coingecko:bitcoin": -43.57,
      "coingecko:ethereum": -45.55,
      "coingecko:solana": null,
      "coingecko:dogecoin": "NaN",
    },
  },
  "llama.fi/pools": {
    status: "success",
    data: [
      pool({ stablecoin: false, apy: 90 }),
      pool({ pool: "f981a304-bb6c-45b8-b0c5-fd2f515ad23a", apy: 3.20386 }),
      pool({}),
      pool({ tvlUsd: 9e6 }),
      pool({ outlier: true }),
      pool({ apy: 8.1 }),
    ],
  },
  lido: { data: { smaApr: 2.3858 } },
  publicnode: { result: "0x27c1a51" },
  kalshi: {
    markets: [
      market("27MAR-H0", "2027-03-17T17:59:00Z", "0.90", "0.92"),
      market("27JAN-H25", "2027-01-27T18:59:00Z", "0.16", "0.18"),
      market("27JAN-H0", "2027-01-27T18:59:00Z", "0.82", "0.84"),
      market("26DEC-C25", "2026-12-09T18:59:00Z", "0.99", "1.00"),
    ],
  },
});

function fixture() {
  let time = START;
  let change: Record<string, unknown> = {};
  const store = new Map<string, string>();
  const fetchImpl = vi.fn(async (request: Request) => {
    const all = { ...answers(time), ...change };
    const key = Object.keys(all).find((part) => request.url.includes(part))!;
    const body = all[key];
    if (body === undefined) return new Response(null, { status: 503 });
    // In small pieces, as a long list arrives.
    const text = JSON.stringify(body);
    return new Response(
      new ReadableStream({
        start(stream) {
          for (let at = 0; at < text.length; at += 7)
            stream.enqueue(new TextEncoder().encode(text.slice(at, at + 7)));
          stream.close();
        },
      }),
    );
  });
  const env = {
    EDGE_CACHE: {
      get: async (key: string) => store.get(key) ?? null,
      put: async (key: string, value: string) => void store.set(key, value),
    },
  };
  const ctx = { now: () => time, env, fetchImpl } as unknown as PortalContext;
  return {
    env,
    store,
    refresh: () => refreshFigures(ctx),
    answer: (to: Record<string, unknown>) => void (change = to),
    later: (minutes: number) => void (time += minutes * MINUTE),
    async visit() {
      const response = await opening(
        new Request("https://portal.example/api/onboarding"),
        ctx,
      );
      if (!response.ok) return response.status;
      const { suggestions, figures } = await response.json();
      expect(suggestions).toEqual([]);
      return Object.fromEntries(
        Object.entries(figures as Record<string, { context: string }>).map(
          ([id, { context }]) => [id, context],
        ),
      );
    },
  };
}

it("words every figure from its source, and leaves out a value that is none", async () => {
  const { refresh, visit } = fixture();
  expect(await visit()).toBe(503);
  await refresh();
  expect(await visit()).toEqual({
    "btc-bets": "$2.8B in open BTC bets",
    "btc-100": "$100 buys 0.00202 BTC",
    "usdt-rate": "USDT earns 3.20% a year on Aave",
    // A move that rounds to nothing has no sign.
    "eth-day": "ETH 0.0% in a day",
    "link-month": "LINK −10% in 30 days",
    "btc-gold-day": "BTC −2.8%, gold +0.1% in a day",
    "hype-bets": "$1.3B in open HYPE bets",
    // The nearest meeting, though the list starts with a later one.
    fed: "83% odds of a hold on Jan 27",
    "high-yields": "2 big dollar pools pay over 8%",
    gold: "Gold $3,552 an ounce",
    "btc-eth-year": "BTC −44%, ETH −46% in a year",
    "sol-bets": "$302M in open SOL bets",
    "staked-eth": "Staked ETH earns 2.39% a year",
    usde: "1 USDe is $0.9994",
    "btc-month": "BTC −17% in 30 days",
    "btc-week": "BTC +1.1% in 7 days",
    "eth-transfer": "A transfer costs under $0.01",
  });
});

it("keeps the last figure of a source that fails, for two hours", async () => {
  const { refresh, answer, later, visit } = fixture();
  await refresh();
  const before = await visit();
  answer({ lido: undefined, hyperliquid: [{ universe: [] }, []] });
  later(20);
  await refresh();
  expect(await visit()).toEqual(before);
  later(100);
  const after = await visit();
  expect(after).not.toHaveProperty("staked-eth");
  expect(after).not.toHaveProperty("btc-bets");
  expect(after).toHaveProperty("usde");
  later(20);
  expect(await visit()).toBe(503);
});

it("stores figures on a cron run whose stories fail, and still reports it", async () => {
  const { env, store } = fixture();
  const now = Date.now();
  vi.stubGlobal("fetch", async (request: Request) => {
    const all = answers(now);
    return Response.json(
      all[Object.keys(all).find((part) => request.url.includes(part))!],
    );
  });
  try {
    await expect(
      handleScheduled(
        {
          ...env,
          BETTER_AUTH_URL: "https://portal.example",
          PORTAL_HOSTS: "portal.example",
          PORTAL_UPSTREAM_ORIGIN: "https://pages.example",
          // Nothing listens here, so the stories' run cannot sign in.
          HYPERDRIVE: { connectionString: "postgresql://x:x@127.0.0.1:1/x" },
        } as unknown as Parameters<typeof handleScheduled>[0],
        () => {},
      ),
    ).rejects.toThrow();
    expect([...store.keys()]).toContain("opening-figures:v1");
  } finally {
    vi.unstubAllGlobals();
  }
});
