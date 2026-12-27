// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PortalContext } from "./context";
import { opening } from "./opening";
import { cardsFrom, readOf, type ToolEvent } from "./opening-cards";

const NOW = Date.parse("2026-12-18T13:32:00Z");
const PORTAL = "https://portal.example";

const seconds = (at: number) => at / 1000;
/** A package result as the host records it. */
const answered = (
  result: object,
  {
    tool = "defillama_prices",
    at = NOW,
    printed = "",
    from = "aomi/defillama",
  } = {},
): ToolEvent => ({
  type: "message",
  tool_name: tool,
  tool_result: ["topic", JSON.stringify(result)],
  occurred_at: seconds(at),
  display: {
    chips: [{ icon: `package:${from}`, label: "DefiLlama" }],
    details: [{ label: `From ${from}` }, { label: "Rate", value: printed }],
  },
});
const copper = {
  query: "COPR",
  key: "coingecko:copper",
  symbol: "COPR",
  price_usd: 4.2099,
  updated_at: "2026-12-18T13:20:00Z",
  change_pct: -8.031,
};
const tin = { ...copper, key: "coingecko:tin", symbol: "TIN", price_usd: 9 };
const prices = (...rows: object[]) => ({
  source: "defillama",
  change_period: "24h",
  prices: rows,
});
const news = (change: object = {}): ToolEvent => ({
  type: "message",
  tool_name: "web_search",
  occurred_at: seconds(NOW),
  result: {
    results: [
      {
        title: HEADLINE,
        url: "https://news.example/copper",
        snippet: "Copper sellers returned.",
        age: "3 hours ago",
        ...change,
      },
    ],
  },
});
const HEADLINE = "Copper token slides after mine reopens";
const idea = {
  prompt: "Is the Copper token's drop a dip or a turn?",
  asset: "Copper",
  tool: "defillama_prices",
  metric: "change_pct",
  url: "https://news.example/copper",
};
const reply = (...ideas: object[]) => `~~~ideas\n${JSON.stringify(ideas)}\n~~~`;
const cards = (
  change: object,
  events: ToolEvent[] = [answered(prices(tin, copper)), news()],
  now = NOW,
) =>
  cardsFrom(
    reply({ ...idea, ...change }),
    events.flatMap((event) => readOf(event) ?? []),
    now,
  );

const bullish = { intent: "bullish", action: "buy" };
const bearish = { intent: "bearish", action: "reduce" };
const uncertain = { intent: "uncertain", action: "observe" };
const income = { intent: "income", action: "lend" };
const outcome = { intent: "event_yes", action: "predict_yes" };

it("keeps the agent's alternatives only on a card with a current matching read", () => {
  const candidateActions = [bearish, bullish, uncertain];
  expect(cards({ candidateActions })[0]?.card).toEqual({
    ...cards({})[0]!.card,
    prompt: idea.prompt + " Ask my view first, then help me decide.",
    candidateActions,
  });
  const prompt = "Copper " + "x".repeat(100) + "?";
  expect(cards({ prompt, candidateActions })).toEqual(cards({ prompt }));
  expect(cards({ candidateActions }, [answered(prices(tin)), news()])).toEqual(
    [],
  );
  expect(
    cards(
      { candidateActions },
      [answered(prices(copper)), news()],
      NOW + 3_600_000,
    ),
  ).toEqual([]);
});

it.each([
  { hints: [bullish] },
  { hints: [bullish, bearish, uncertain, income, outcome] },
  { hints: [bullish, bullish] },
  { hints: [bearish, { intent: "bearish", action: "sell" }] },
  { hints: [bullish, { intent: "uncertain", action: "buy" }] },
  { hints: [bullish, { intent: "__proto__", action: "observe" }] },
  { hints: [bullish, { ...bearish, asset: "TIN" }] },
  { hints: [bullish, { ...bearish, action: "sell $500" }] },
  { hints: [bullish, null] },
  { hints: "Buy now" },
  { hints: [uncertain, income] },
  { hints: [uncertain, outcome] },
])(
  "drops malformed or unsupported hints without losing the card: $hints",
  ({ hints }) => {
    expect(cards({ candidateActions: hints })).toEqual(cards({}));
  },
);

it.each([
  { tool: "lend_rates", hint: income },
  { tool: "outcome_prices", hint: outcome },
])("accepts alternatives grounded in $tool", ({ tool, hint }) => {
  const candidateActions = [hint, uncertain];
  expect(
    cards({ candidateActions, tool }, [
      answered(prices(copper), { tool }),
      news(),
    ])[0]?.card.candidateActions,
  ).toEqual(candidateActions);
});

it("prints the figure, unit, source and time of the asset's own record", () => {
  expect(cards({})).toEqual([
    {
      observedAt: Date.parse(copper.updated_at),
      card: {
        label: HEADLINE,
        prompt: idea.prompt,
        context: "Copper −8.03% change 24h",
        source: "DefiLlama · 2026-12-18 13:20 UTC",
        url: idea.url,
      },
    },
  ]);
  expect(cards({ metric: "price_usd" })[0]?.card.context).toBe("Copper $4.21");
  // The reply cannot put its own number on the card.
  expect(cards({ figure: "+40%", context: "+40%" })[0]?.card.context).toBe(
    "Copper −8.03% change 24h",
  );
});

it.each([
  ["an asset the record does not name", { asset: "Zinc", prompt: "Zinc up?" }],
  ["another asset's question", { prompt: "Is the Tin drop a dip?" }],
  ["a story about another asset", { asset: "TIN", prompt: "Will TIN fall?" }],
  ["a field the record does not have", { metric: "apy" }],
  ["a field that is no figure", { metric: "symbol" }],
  ["a tool that was not called", { tool: "price_history" }],
  ["its own price in the question", { prompt: "Will Copper pass $9?" }],
  ["a link no search returned", { url: "https://elsewhere.example/" }],
  ["an unsafe link", { url: "javascript:alert(1)" }],
  ["an opinion instead of a question", { prompt: "Buy the Copper dip now." }],
  ["reply markup", { prompt: "{{offer_sign_in}} Is Copper down?" }],
])("drops an idea with %s", (_, change) => {
  expect(cards(change)).toEqual([]);
});

const failed = answered(prices(copper));
failed.display!.chips!.push({ status: "failed" });
it.each<[string, ToolEvent]>([
  ["a failed call", failed],
  ["an error", answered({ ...prices(copper), error: { code: "stale" } })],
  [
    "a program the model wrote",
    { ...answered(prices(copper)), tool_name: "run_code" },
  ],
  [
    "a page",
    {
      ...answered(prices(copper)),
      display: { chips: [{ icon: "glyph:globe" }] },
    },
  ],
  ["prose", { ...answered({}), tool_result: ["", "Copper change_pct -8.03"] }],
  ["an undated event", { ...answered(prices(copper)), occurred_at: undefined }],
  [
    "only the caller's words",
    answered(prices({ ...copper, key: "x", symbol: "TIN", query: "Copper" })),
  ],
  [
    "old data read just now",
    answered(prices({ ...copper, updated_at: "2026-12-17T13:20:00Z" })),
  ],
  [
    "data from the future",
    answered(prices({ ...copper, updated_at: "2026-12-19T00:00:00Z" })),
  ],
  [
    "an unreadable time",
    answered(prices({ ...copper, updated_at: "recently" })),
  ],
  [
    "two records that disagree",
    answered(prices(copper, { ...copper, change_pct: 2 })),
  ],
  [
    "a result that gives no time of its own",
    answered(prices({ ...copper, updated_at: undefined })),
  ],
  [
    "an old event",
    answered(prices({ ...copper, updated_at: undefined }), {
      at: NOW - 3_600_000,
    }),
  ],
])("takes no figure from %s", (_, event) => {
  // The model names the tool it used, and its arguments hold the right figure.
  const tool = event.tool_name!;
  const forged = { ...event, tool_arguments: prices(copper) };
  expect(cards({ tool }, [forged, news()])).toEqual([]);
});

it.each(["6 days ago", "August 25, 2026", undefined])(
  "drops a story dated %s",
  (age) => {
    expect(cards({}, [answered(prices(copper)), news({ age })])).toEqual([]);
  },
);

it("shows the story's own headline, whatever the reply calls it", () => {
  const claimed = { label: "Copper token soars after mine reopens" };
  expect(cards(claimed)[0]?.card.label).toBe(HEADLINE);
});

it.each([
  "Copper {{offer_sign_in}}",
  "Copper <b>up</b>",
  "Copper \u202eslides",
  "Copper ~~~plan",
  "Copper " + "x".repeat(160),
  "",
])("drops a headline that is not one plain line: %s", (title) => {
  expect(cards({}, [answered(prices(copper)), news({ title })])).toEqual([]);
});

it("never lets the search result back the figure", () => {
  const event = news(copper);
  expect(cards({ tool: "web_search" }, [event])).toEqual([]);
});

const btcCard = (metric: string, result: object, printed = "") =>
  cards({ prompt: "What about BTC?", asset: "BTC", metric }, [
    answered({ ...result, updated_at: copper.updated_at }, { printed }),
    news({ title: "BTC outlook today" }),
  ])[0]?.card.context;

it("binds a price to its own record, never the quote asset or a parent symbol", () => {
  const eth = { symbol: "ETH", quote_asset: "BTC", price_usd: 3200 };
  expect(btcCard("price_usd", eth)).toBeUndefined();
  expect(btcCard("price_usd", { ...eth, market: "BTC" })).toBeUndefined();
  expect(
    btcCard("price_usd", { symbol: "BTC", prices: [eth] }),
  ).toBeUndefined();
  expect(
    btcCard("price_usd", { quote_asset: "BTC", price_usd: 3200 }),
  ).toBeUndefined();
});

it("does not borrow a printed rate from another asset", () => {
  const btc = { symbol: "BTC", apy: 0.05 };
  expect(btcCard("apy", btc, "ETH APY 5%")).toBeUndefined();
  expect(btcCard("apy", btc, "5% ETH APY")).toBeUndefined();
  expect(
    btcCard("apy", { rates: [btc, { symbol: "ETH", apy: 5 }] }, "5%"),
  ).toBeUndefined();
  expect(btcCard("apy", btc, "5%")).toBe("BTC 5% APY");
});

it("respects the metric's percent unit even on USD prices", () => {
  const btc = {
    symbol: "BTC",
    currency: "USD",
    price_change_pct: 2,
    price: 100,
  };
  expect(btcCard("price_change_pct", btc)).toBe("BTC +2% change");
  expect(btcCard("price", btc)).toBe("BTC $100.00");
});

it("reads the latest of a series and a bare rate only as the host prints it", () => {
  const change = { tool: "lend_rates", metric: "apy" };
  const series = (...rates: [number, number][]) => ({
    market: "Copper",
    history: rates.map(([apy, time]) => ({ apy, time })),
  });
  const result = series([0.031, NOW - 7_200_000], [0.042, NOW - 60_000]);
  const rate = (printed: string) =>
    cards(change, [answered(result, { tool: "lend_rates", printed }), news()]);
  expect(rate("4.2%")[0]?.card.context).toBe("Copper 4.2% APY");
  // 0.042 could be 4.2% or 0.04%. Nothing here says which.
  expect(rate("")).toEqual([]);
  expect(rate("9.9%")).toEqual([]);
});

/** Hyperliquid's own SOL record of 26 December 2026, cut to a few hours. */
describe("a funding record", () => {
  const READ = 1_798_320_009_000;
  const rows = [
    ["-0.0000248693", 1_798_261_200_109],
    ["0.0000004094", 1_798_282_800_053],
    ["0.0000066839", 1_798_318_800_000],
  ] as const;
  const sol = (
    hours: readonly (readonly [string, number])[],
    prints: string[],
  ) => {
    const event = answered(
      {
        funding: hours.map(([fundingRate, time]) => ({
          coin: "SOL",
          fundingRate,
          premium: "-0.0001408458",
          time,
        })),
      },
      { tool: "hyperliquid_funding", at: READ, from: "aomi/hyperliquid" },
    );
    event.display!.details!.push(
      ...prints.map((value) => ({ label: "Latest", value })),
    );
    return cards(
      {
        prompt: "How will SOL funding develop?",
        asset: "SOL",
        tool: "hyperliquid_funding",
        metric: "fundingRate",
      },
      [
        event,
        { ...news({ title: "SOL longs build" }), occurred_at: seconds(READ) },
      ],
      READ,
    )[0]?.card.context;
  };
  const HOST = [
    "+0.0007% per hour",
    "+0.0003% per hour over 22 hours",
    "+2.19%",
  ];

  it("keeps the host's precision, sign and period", () => {
    expect(sol(rows, HOST)).toBe("SOL +0.0007% per hour funding rate");
    expect(sol(rows, [...HOST, "+0.0007% / h"])).toBe(
      "SOL +0.0007% per hour funding rate",
    );
    const fallen = [[rows[0][0], rows[2][1]]] as const;
    expect(sol(fallen, ["-0.0025% per hour"])).toBe(
      "SOL −0.0025% per hour funding rate",
    );
    expect(sol(rows, ["0.0007% / 8h"])).toBe(
      "SOL 0.0007% per 8 hours funding rate",
    );
  });

  it.each([
    ["the opposite sign", ["-0.0007% per hour"]],
    ["a nonzero rate as zero", ["+0.00% per hour", "0%"]],
    ["two periods", ["+0.0007% per hour", "+0.0007% per day"]],
    ["two precisions", ["+0.0007% per hour", "+0.00067% per hour"]],
    ["no period", ["+0.0007%"]],
    ["only another figure", ["+0.0003% per hour"]],
  ])("prints nothing when the host prints %s", (_, prints) => {
    expect(sol(rows, prints)).toBeUndefined();
  });

  it("does not take a negative rate for an unsigned print", () => {
    expect(
      sol([[rows[0][0], rows[2][1]]], ["0.0025% per hour"]),
    ).toBeUndefined();
  });
});

it("never rounds a small change to none", () => {
  const moved = (change_pct: number) =>
    cards({}, [answered(prices({ ...copper, change_pct })), news()])[0]?.card
      .context;
  expect(moved(-0.0032)).toBe("Copper −0.0032% change 24h");
  expect(moved(0.612)).toBe("Copper +0.61% change 24h");
  expect(moved(0)).toBe("Copper 0% change 24h");
});

it("refuses replies that are not ideas and repeats", () => {
  const reads = [answered(prices(copper)), news()].flatMap(
    (e) => readOf(e) ?? [],
  );
  for (const text of ["Copper is down 8.03%.", "~~~ideas\n{not json\n~~~"])
    expect(cardsFrom(text, reads, NOW)).toEqual([]);
  expect(cardsFrom(reply(idea, idea), reads, NOW)).toHaveLength(1);
});

const stored = new Map<string, Response>();
beforeEach(() => {
  stored.clear();
  vi.stubGlobal("caches", {
    default: {
      match: async (key: Request) => stored.get(key.url)?.clone(),
      put: async (key: Request, value: Response) =>
        void stored.set(key.url, value),
      delete: async (key: Request) => stored.delete(key.url),
    },
  });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const page = (events: object[], cursor = "1", has_more = false) =>
  Response.json({ session_id: "s", cursor, events, has_more });
const finished = [
  answered(prices(copper)),
  news(),
  { type: "message", sender: "agent", content: reply(idea) },
  { type: "turn_state_changed", state: "complete" },
];
function fixture(...pages: Response[]) {
  let time = NOW;
  const send = vi.fn(async (_: Request) => pages.shift()!);
  const signInAnonymous = vi.fn(async (_: { headers: Headers }) => ({
    headers: new Headers({ "set-cookie": "session=ideas; Path=/; HttpOnly" }),
  }));
  const ctx = {
    now: () => time,
    wait: async (ms: number) => void (time += ms),
    portalOrigin: PORTAL,
    env: {} as PortalContext["env"],
    auth: () => ({ api: { signInAnonymous } }),
  } as unknown as PortalContext;
  const visit = () =>
    opening(
      new Request(`${PORTAL}/api/onboarding?wallet=private`, {
        headers: { cookie: "session=visitor" },
      }),
      ctx,
      send,
    );
  return { ctx, send, signInAnonymous, visit };
}

it("shares the validated alternatives with their story through the cache", async () => {
  const candidateActions = [
    bullish,
    bearish,
    { intent: "hedge", action: "hedge" },
    uncertain,
  ];
  const { visit, send } = fixture(
    page([
      ...finished.slice(0, 2),
      {
        type: "message",
        sender: "agent",
        content: reply({ ...idea, candidateActions }),
      },
      ...finished.slice(3),
    ]),
  );
  const first = await (await visit()).json();
  expect(first.suggestions[0].candidateActions).toEqual(candidateActions);
  expect(await (await visit()).json()).toEqual(first);
  expect(send).toHaveBeenCalledTimes(1);
});

it("researches once as its own guest and shares the batch", async () => {
  const { send, signInAnonymous, visit } = fixture(
    page([{ type: "turn_state_changed", state: "processing" }]),
    page(finished, "2"),
  );
  const first = await visit();
  const body = await first.json();
  expect(body.suggestions).toHaveLength(1);
  expect(await (await visit()).json()).toEqual(body);
  expect(send).toHaveBeenCalledTimes(2);

  const [start, poll] = send.mock.calls.map(([request]) => request);
  expect(start!.url).toBe(`${PORTAL}/v1/agent/chat`);
  expect(poll!.url).toBe(`${PORTAL}/v1/agent/chat/s?cursor=1`);
  // Nothing of the visitor reaches the shared turn, and it asserts no hints.
  expect(start!.headers.get("cookie")).toBe("session=ideas");
  expect(signInAnonymous.mock.calls[0]![0].headers.has("cookie")).toBe(false);
  const sent = await start!.json();
  expect(Object.keys(sent)).toEqual(["message"]);
  expect(sent.message).toContain("candidateActions");
  expect(sent.message).not.toMatch(/private|\bETH\b|Aave|Bitcoin/);
});

it("ends a batch before its oldest figure turns an hour old", async () => {
  const early = "2026-12-18T12:45:00Z";
  const events = [
    answered(prices({ ...copper, updated_at: early })),
    ...finished.slice(1),
  ];
  const { ctx, send, visit } = fixture(page(events), page(finished));
  const first = await visit();
  expect(first.headers.get("cache-control")).toBe("public, max-age=780");
  expect((await first.json()).expiresAt).toBe("2026-12-18T13:45:00.000Z");
  // Even a cache that keeps it too long does not serve it.
  await ctx.wait(780_000);
  await visit();
  expect(send).toHaveBeenCalledTimes(2);
});

it("holds other visitors off while a batch is researched and after it fails", async () => {
  const { send, visit } = fixture(
    page([{ type: "turn_state_changed", state: "failed" }]),
  );
  const researching = visit();
  await vi.waitFor(() =>
    expect(stored.has(`${PORTAL}/api/onboarding/busy`)).toBe(true),
  );
  const [second, first] = [await visit(), await researching];
  for (const response of [first, second, await visit()]) {
    expect(response!.status).toBe(503);
    expect(response!.headers.get("cache-control")).toBe("no-store");
    expect(response!.headers.get("retry-after")).toBe("20");
  }
  expect(send).toHaveBeenCalledTimes(1);
});

it.each([
  [
    "asks a question back",
    [page([{ type: "turn_state_changed", state: "awaiting_action" }])],
  ],
  ["supports no idea", [page(finished.slice(2))]],
  ["is refused", [Response.json({}, { status: 402 })]],
  ["never finishes", Array.from({ length: 200 }, () => page([]))],
])("shows no ideas when the turn %s", async (_, pages) => {
  const { visit } = fixture(...pages);
  expect((await visit()).status).toBe(503);
  expect(stored.has(`${PORTAL}/api/onboarding`)).toBe(false);
});

it("starts nothing past the spend limit", async () => {
  const { ctx, send, signInAnonymous, visit } = fixture();
  ctx.env.OPENING_LIMIT = { limit: async () => ({ success: false }) };
  expect((await visit()).status).toBe(503);
  expect(signInAnonymous).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});
