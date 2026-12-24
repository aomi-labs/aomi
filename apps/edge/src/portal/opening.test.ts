// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { PortalContext } from "./context";
import { opening } from "./opening";

function fixture() {
  const time = Date.now();
  const run = vi.fn(async () => ({
    response: JSON.stringify([
      "What moved ETH?",
      "How do I compare yields?",
      "What moved ETH?",
      "What is gas?",
      "How do I read a portfolio?",
      "Send my wallet funds?",
      "https://example.com?",
    ]),
  }));
  const fetchImpl = vi.fn(async (_: Request) =>
    Response.json([
      {
        symbol: "eth",
        price_change_percentage_24h: 1,
        last_updated: new Date(time).toISOString(),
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
  return { ctx, req, run, fetchImpl };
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
    const { ctx, req, run, fetchImpl } = fixture();
    const res = await opening(req, ctx);
    expect(res.headers.get("cache-control")).toContain("max-age=900");
    expect(fetchImpl.mock.calls[0]![0].headers.has("cookie")).toBe(false);
    expect(JSON.stringify(run.mock.calls)).not.toContain("wallet=private");
    const { suggestions } = await res.json();
    expect(suggestions).toEqual(
      [
        "What moved ETH?",
        "How do I compare yields?",
        "What is gas?",
        "How do I read a portfolio?",
      ].map((prompt) => ({
        label: prompt,
        prompt,
      })),
    );
  });
  it("does not generate from stale data or on a throttled miss", async () => {
    const { ctx, req, run, fetchImpl } = fixture();
    ctx.now = () => Date.now() + 901000;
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
