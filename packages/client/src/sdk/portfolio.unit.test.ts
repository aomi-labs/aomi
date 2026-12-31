import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PortfolioResponse } from "../portfolio";
import { Aomi } from "./aomi";
import { portfolioFresh, portfolioSettled } from "./portfolio";

const client = (fetch: typeof globalThis.fetch) =>
  new Aomi({ baseUrl: "https://portal.test", guest: false, fetch }).portfolio;

it("reads one asset's price history by asset and span", async () => {
  const body = {
    asset: "eip155:8453/native",
    span: "30d",
    points: [
      [1_762_905_600, 2039.55],
      [1_765_411_200, 1444.82],
    ],
    source: "defillama",
    fetched_at: 1_765_411_260,
  };
  const fetch = vi.fn(async () => Response.json(body));
  const history = await client(fetch).priceHistory({
    asset: "eip155:8453/native",
    span: "30d",
  });
  expect(history).toEqual(body);
  const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(
    "https://portal.test/v1/prices/history?asset=eip155%3A8453%2Fnative&span=30d",
  );
  expect(init.method).toBe("GET");
});

it("rejects when the asset has no price", async () => {
  const fetch = vi.fn(
    async () =>
      new Response("not_found", { status: 404, statusText: "Not Found" }),
  );
  await expect(
    client(fetch).priceHistory({ asset: "eip155:1/0xdead", span: "7d" }),
  ).rejects.toMatchObject({ status: 404 });
});

describe("portfolio inventory", () => {
  it("checks a stored revision separately from a confirmation refresh", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ revision: "same", unchanged: true }),
      )
      .mockResolvedValueOnce(Response.json({ revision: "new", wallets: [] }));
    const portfolio = client(fetch);
    expect(await portfolio.poll(["a", "b"], "same")).toEqual({
      revision: "same",
      unchanged: true,
    });
    await portfolio.get({ wallets: ["a"], confirmed: true });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "https://portal.test/v1/portfolio?wallets=a%2Cb&stored=1&revision=same",
      "https://portal.test/v1/portfolio?wallets=a&confirmed=1",
    ]);
  });

  it("preserves case, encodes inventory filters and clears a personal choice explicitly", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ rows: [], total: 0 }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    const portfolio = client(fetch);
    await portfolio.tokens({
      wallets: ["A", "B"],
      chain: "solana:mainnet",
      kind: "hidden",
      q: "AbC+?",
      offset: 60,
      limit: 60,
    });
    const url = new URL(fetch.mock.calls[0]![0]);
    expect(url.pathname).toBe("/v1/portfolio/tokens");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      wallets: "A,B",
      chain: "solana:mainnet",
      kind: "hidden",
      q: "AbC+?",
      offset: "60",
      limit: "60",
    });
    await portfolio.chooseToken("solana:mainnet", "AbC", null);
    expect(fetch.mock.calls[1]![0]).toBe(
      "https://portal.test/v1/portfolio/token-choice",
    );
    expect(fetch.mock.calls[1]![1].method).toBe("POST");
    expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({
      chain: "solana:mainnet",
      address: "AbC",
      choice: null,
    });
  });
});

describe("more wallets than one request takes", () => {
  const names = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`);
  /** The API: refuses over ten wallets, and pages three tokens per wallet. */
  const api = (generation = () => "1", fail?: string) => {
    const asked: Record<string, string>[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const query = Object.fromEntries(url.searchParams);
      const wallets = query.wallets!.split(",");
      asked.push(query);
      if (wallets.length > 10) return new Response("", { status: 400 });
      if (fail && !query.stored && wallets.includes(fail))
        return new Response("", { status: 502 });
      if (url.pathname.endsWith("/tokens")) {
        const rows = wallets.flatMap((wallet) =>
          [0, 1, 2].map((i) => ({ wallet, token: `${wallet}-${i}` })),
        );
        const offset = Number(query.offset);
        return Response.json({
          rows: rows.slice(offset, offset + Number(query.limit)),
          total: rows.length,
        });
      }
      const revision = `${wallets[0]}@${generation()}`;
      return Response.json(
        query.revision === revision
          ? { unchanged: true, revision }
          : { wallets: wallets.map((wallet) => ({ wallet })), revision },
      );
    });
    return { asked, client: client(fetch as typeof globalThis.fetch) };
  };
  const read = (update: object) =>
    (update as { wallets: { wallet: string }[] }).wallets.map((w) => w.wallet);

  it.each([9, 10, 11, 21])("reads all %i wallets once, in order", async (n) => {
    const { client, asked } = api();
    const wallets = names(n);
    expect(read(await client.get({ wallets, stored: true }))).toEqual(wallets);
    expect(asked).toHaveLength(Math.ceil(n / 10));
    expect(read(await client.get({ wallets }))).toEqual(wallets);
  });

  it("refreshes the later batches when one fails, then reports it", async () => {
    const { client, asked } = api(undefined, "w12");
    await expect(
      client.get({ wallets: names(23), confirmed: true }),
    ).rejects.toMatchObject({ status: 502 });
    expect(
      asked.map((q) => [q.wallets!.split(",").length, q.confirmed]),
    ).toEqual([
      [10, "1"],
      [10, "1"],
      [3, "1"],
    ]);
  });

  it("stops refreshing batches once the caller aborts", async () => {
    const { client, asked } = api();
    const controller = new AbortController();
    const reading = client.get(
      { wallets: names(23) },
      { signal: controller.signal },
    );
    controller.abort();
    await expect(reading).rejects.toThrow(/abort/i);
    expect(asked).toHaveLength(1);
  });

  it("polls each batch by its own revision and fills in the unchanged ones", async () => {
    let calls = 0;
    let current = () => "1";
    const { client } = api(() => current());
    const wallets = names(12);
    const { revision } = await client.get({ wallets, stored: true });
    expect(await client.poll(wallets, revision!)).toEqual({
      unchanged: true,
      revision,
    });
    // Fewer wallets than the revision covers is a change, not "unchanged".
    const fewer = names(10);
    expect(read(await client.poll(fewer, revision!))).toEqual(fewer);
    // The store changes between the two batches of one poll.
    current = () => (calls++ ? "2" : "1");
    const next = await client.poll(wallets, revision!);
    expect(read(next)).toEqual(wallets);
    expect(next.revision).toBe("w0@2,w10@2");
  });

  it("pages the token inventory across batches without gaps or repeats", async () => {
    const { client } = api();
    const tokens: unknown[] = [];
    for (let offset = 0; offset < 69; offset += 20) {
      const page = await client.tokens({
        wallets: names(23),
        kind: "hidden",
        offset,
        limit: 20,
      });
      expect(page.total).toBe(69);
      tokens.push(...page.rows.map((row) => row.token));
    }
    expect(tokens).toEqual(
      names(23).flatMap((wallet) => [0, 1, 2].map((i) => `${wallet}-${i}`)),
    );
  });
});

it("unwraps a stored position and reads a fresh one on request", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ position: { key: "a/b" } }))
    .mockResolvedValueOnce(Response.json({ fresh: { position: null } }));
  expect(await client(fetch).position("a/b")).toEqual({ key: "a/b" });
  expect(await client(fetch).freshPosition("a/b")).toEqual({ position: null });
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    "https://portal.test/v1/portfolio/position?key=a%2Fb",
    "https://portal.test/v1/portfolio/position?key=a%2Fb&fresh=1",
  ]);
});

/** One wallet on one chain, read just now. */
const snapshot = (stage: string, revision: string, chain: object = {}) =>
  ({
    revision,
    wallets: [
      {
        chains: [
          { stage, coverage: "full", updated_at: Date.now() / 1000, ...chain },
        ],
      },
    ],
  }) as unknown as PortfolioResponse;

it("unwraps what a position earned over a span", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(
      Response.json({ key: "a/b", span: "30d", details: { fee: 0.1 } }),
    );
  expect(
    await client(fetch).positionDetails({ key: "a/b", span: "30d" }),
  ).toEqual({ fee: 0.1 });
  expect(String(fetch.mock.calls[0]![0])).toBe(
    "https://portal.test/v1/portfolio/position/details?key=a%2Fb&span=30d",
  );
});

it("judges whether a read is settled and fresh", () => {
  expect(portfolioSettled(snapshot("rest", "1"))).toBe(false);
  expect(portfolioSettled(snapshot("done", "1"))).toBe(true);
  expect(portfolioSettled({ wallets: [] })).toBe(true);

  const now = Math.floor(Date.now() / 1000);
  const fresh = (chain?: object, stage = "done") =>
    portfolioFresh(snapshot(stage, "1", chain));
  expect(fresh()).toBe(true);
  expect(portfolioFresh({ wallets: [] })).toBe(false);
  expect(fresh({ updated_at: now - 299 })).toBe(true);
  expect(fresh({ updated_at: now - 301 })).toBe(false);
  expect(fresh({ coverage: "partial" })).toBe(true);
  expect(fresh({ coverage: "failed" })).toBe(false);
  expect(fresh({}, "rest")).toBe(false);
});

describe("refresh", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** The API: `fresh` answers when told, stored reads from `stored`. */
  const api = () => {
    const signals: AbortSignal[] = [];
    const urls: string[] = [];
    let land!: (body: object | Error) => void;
    const landed = new Promise<Response>((resolve, reject) => {
      land = (body) =>
        body instanceof Error ? reject(body) : resolve(Response.json(body));
    });
    const stored: (() => Promise<Response>)[] = [];
    const fetch = vi.fn((url: string, init: RequestInit) => {
      urls.push(new URL(url).search);
      signals.push(init.signal!);
      const answer = url.includes("stored=1")
        ? (
            stored.shift() ??
            (async () => Response.json({ unchanged: true, revision: "" }))
          )()
        : landed;
      return Promise.race([
        answer,
        new Promise<never>((_, reject) =>
          init.signal!.addEventListener("abort", () =>
            reject(init.signal!.reason),
          ),
        ),
      ]);
    });
    return {
      land,
      stored,
      signals,
      urls,
      portfolio: client(fetch as unknown as typeof globalThis.fetch),
    };
  };
  const collect = (reading: AsyncGenerator<PortfolioResponse>) => {
    const seen: (string | undefined)[] = [];
    const done = (async () => {
      for await (const next of reading) seen.push(next.revision);
    })();
    done.catch(() => {});
    return { seen, done };
  };
  const answer = (body: object) => async () => Response.json(body);

  it("shows stored holdings while the read runs, then follows its stages", async () => {
    const { land, stored, urls, portfolio } = api();
    stored.push(answer(snapshot("known", "a")));
    const { seen, done } = collect(
      portfolio.refresh(["w"], { confirmed: true }),
    );
    await vi.advanceTimersByTimeAsync(1500);
    expect(seen).toEqual(["a"]);
    land(snapshot("rest", "b"));
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toEqual(["a", "b"]);
    stored.push(answer({ unchanged: true, revision: "b" }));
    stored.push(answer(snapshot("done", "c")));
    await vi.advanceTimersByTimeAsync(3000);
    await done;
    expect(seen).toEqual(["a", "b", "c"]);
    expect(urls).toEqual([
      "?wallets=w&confirmed=1",
      "?wallets=w&stored=1",
      "?wallets=w&stored=1&revision=b",
      "?wallets=w&stored=1&revision=b",
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("drops a stored read that began before the fresh answer", async () => {
    const { land, stored, signals, portfolio } = api();
    stored.push(() => new Promise(() => {}));
    const { seen, done } = collect(portfolio.refresh(["w"]));
    await vi.advanceTimersByTimeAsync(1500);
    land(snapshot("done", "fresh"));
    await vi.advanceTimersByTimeAsync(0);
    await done;
    expect(seen).toEqual(["fresh"]);
    expect(signals[1]!.aborted).toBe(true);
  });

  it("throws when the fresh read fails, or after four failed polls", async () => {
    const failed = api();
    const first = collect(failed.portfolio.refresh(["w"]));
    failed.land(new Error("offline"));
    await expect(first.done).rejects.toThrow("offline");

    const stuck = api();
    const down = async () => new Response("", { status: 503 });
    stuck.stored.push(down, down, down, down);
    const second = collect(stuck.portfolio.refresh(["w"]));
    stuck.land(snapshot("rest", "a"));
    await vi.advanceTimersByTimeAsync(4500);
    expect(stuck.urls).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(1500);
    await expect(second.done).rejects.toMatchObject({ status: 503 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sends nothing when the signal is already aborted", async () => {
    const { portfolio, urls } = api();
    const signal = AbortSignal.abort();
    await collect(portfolio.refresh(["w"], { signal })).done;
    expect(urls).toEqual([]);
  });

  it("stops every request and timer when the caller breaks out or aborts", async () => {
    const broken = api();
    broken.stored.push(answer(snapshot("known", "a")));
    const breaking = (async () => {
      for await (const _ of broken.portfolio.refresh(["w"])) break;
    })();
    await vi.advanceTimersByTimeAsync(1500);
    await breaking;
    expect(broken.signals[0]!.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);

    const aborted = api();
    const controller = new AbortController();
    const { done } = collect(
      aborted.portfolio.refresh(["w"], { signal: controller.signal }),
    );
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await done;
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("history", () => {
  const tx = (time: number | null) => ({ hash: String(time), time });
  it("keeps a page of several batches free of gaps", async () => {
    const answers = [
      {
        transactions: [tx(90), tx(50)],
        next_until: 50,
        hidden_spam: 1,
        chains: ["eip155:1"],
      },
      {
        transactions: [tx(80), tx(20), tx(null)],
        hidden_spam: 2,
        chains: ["eip155:1"],
        failed: [],
      },
    ];
    const fetch = vi.fn(async () => Response.json(answers.shift()));
    const page = await client(fetch).transactions({
      wallets: Array.from({ length: 11 }, (_, i) => "w" + i),
      kind: "swap",
      aomi: true,
    });
    // 20 waits for the page that also holds the first batch's rows near it.
    // One without a time yet belongs to no page, so it always shows.
    expect(page.transactions.map(({ time }) => time)).toEqual([
      90,
      80,
      50,
      null,
    ]);
    expect(page).toMatchObject({
      next_until: 50,
      hidden_spam: 3,
      chains: ["eip155:1"],
    });
    const [url] = fetch.mock.calls[1] as unknown as [string];
    expect(url).toBe(
      "https://portal.test/v1/portfolio/transactions?kind=swap&wallets=w10&aomi=1",
    );
  });

  it("reads one transaction by chain and hash", async () => {
    const fetch = vi.fn(async () => Response.json(tx(1)));
    await client(fetch).transaction({ chain: "eip155:8453", hash: "0xab" });
    const [url] = fetch.mock.calls[0] as unknown as [string];
    expect(url).toBe(
      "https://portal.test/v1/portfolio/transaction?chain=eip155%3A8453&hash=0xab",
    );
  });
});
