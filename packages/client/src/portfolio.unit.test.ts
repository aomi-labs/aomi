import { describe, expect, it, vi } from "vitest";
import { AomiClient } from "./client";

const client = (fetch: typeof globalThis.fetch) =>
  new AomiClient({ baseUrl: "https://portal.test", guest: false, fetch });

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
  const history = await client(fetch).getPriceHistory({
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
    client(fetch).getPriceHistory({ asset: "eip155:1/0xdead", span: "7d" }),
  ).rejects.toThrow(/HTTP 404/);
});

describe("portfolio inventory", () => {
  it("checks a stored revision separately from a confirmation refresh", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ revision: "same", unchanged: true }),
      )
      .mockResolvedValueOnce(Response.json({ revision: "new", wallets: [] }));
    const client = new AomiClient({
      baseUrl: "https://portal.example",
      fetch,
      guest: false,
    });
    expect(await client.pollPortfolio(["a", "b"], "same")).toEqual({
      revision: "same",
      unchanged: true,
    });
    await client.getPortfolio({ wallets: ["a"], confirmed: true });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "https://portal.example/v1/portfolio?wallets=a%2Cb&stored=1&revision=same",
      "https://portal.example/v1/portfolio?wallets=a&confirmed=1",
    ]);
  });

  it("preserves case, encodes inventory filters and clears a personal choice explicitly", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ rows: [], total: 0 }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    const client = new AomiClient({
      baseUrl: "https://portal.example",
      fetch,
      guest: false,
    });
    await client.getPortfolioTokens({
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
    await client.setPortfolioTokenChoice("solana:mainnet", "AbC", null);
    expect(fetch.mock.calls[1]![0]).toBe(
      "https://portal.example/v1/portfolio/token-choice",
    );
    expect(fetch.mock.calls[1]![1].method).toBe("POST");
    expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({
      chain: "solana:mainnet",
      address: "AbC",
      choice: null,
    });
  });
});
