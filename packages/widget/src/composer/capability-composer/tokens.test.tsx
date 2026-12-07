import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CapabilityPicker } from "./picker";
import {
  compactUsd,
  parseTokenSearch,
  tokenPickerItem,
  tokenSearchChain,
  useTokenResults,
  type TokenSearch,
} from "./tokens";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** The search's contract, as the host lane serves it. */
const FIXTURE = {
  results: [
    {
      chain: "eip155:8453",
      address: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
      symbol: "USDC",
      name: "USD Coin",
      decimals: 6,
      tier: "verified",
      market_cap_usd: 61_200_000_000,
      liquidity_usd: 9_000_000,
      lookalike: false,
      icon: null,
      other_chains: [
        {
          chain: "eip155:1",
          address: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
        },
      ],
    },
    {
      chain: "eip155:8453",
      address: "0x9ded000000000000000000000000000000000001",
      symbol: "SHIB",
      name: "Shiba",
      decimals: 18,
      tier: "listed",
      market_cap_usd: null,
      liquidity_usd: null,
      lookalike: false,
      icon: null,
      other_chains: [],
    },
    {
      chain: "eip155:8453",
      address: "0xbad0000000000000000000000000000000000002",
      symbol: "USDC",
      name: "USD Coin",
      decimals: 6,
      tier: "market",
      market_cap_usd: 1200,
      liquidity_usd: 10,
      lookalike: true,
      icon: null,
      other_chains: [],
    },
    { chain: "eip155:8453", symbol: "NOADDR" },
  ],
};

describe("parseTokenSearch", () => {
  it("reads the rows and drops one without an address", () => {
    const rows = parseTokenSearch(FIXTURE);
    expect(rows.map((row) => row.symbol)).toEqual(["USDC", "SHIB", "USDC"]);
    expect(rows[0]).toMatchObject({
      tier: "verified",
      marketCapUsd: 61_200_000_000,
      otherChains: [{ chain: "eip155:1" }],
    });
    expect(parseTokenSearch({})).toEqual([]);
  });

  it("scopes the search to the tagged chain as the search names it", () => {
    expect(tokenSearchChain([{ kind: "chain", id: "eip155:8453" }])).toBe(
      "eip155:8453",
    );
    expect(
      tokenSearchChain([{ kind: "chain", id: "solana:solana-mainnet" }]),
    ).toBe("solana:mainnet");
    expect(
      tokenSearchChain([{ kind: "chain", id: "solana:solana-devnet" }]),
    ).toBeUndefined();
    expect(tokenSearchChain([{ kind: "wallet", id: "w_1" }])).toBeUndefined();
  });

  it("formats a market cap compactly", () => {
    expect(compactUsd(1_234_000_000)).toBe("$1.2B");
  });
});

describe("token picker rows", () => {
  it("shows one row per token with its chain, short address and tier", () => {
    const items = parseTokenSearch(FIXTURE).map(tokenPickerItem);
    const { container } = render(
      <CapabilityPicker
        pickerId="p"
        pickerRef={{ current: null }}
        visibleGroups={[{ kind: "token", label: "Tokens", items }]}
        highlighted={0}
        onHighlight={() => {}}
        onSelect={() => {}}
        agents
        trigger="$"
        tokenStatus="ready"
      />,
    );
    const rows = [...container.querySelectorAll('[role="option"]')];
    expect(rows).toHaveLength(3);
    const tiers = rows.map(
      (row) =>
        row.querySelector<HTMLElement>("[data-token-tier]")?.dataset.tokenTier,
    );
    expect(tiers).toEqual(["verified", "listed", "lookalike"]);
    expect(
      rows.map((row) => row.querySelector("[data-token-tier]")?.textContent),
    ).toEqual(["Verified", "Unverified", "Lookalike"]);
    expect(rows[0]!.textContent).toContain("0x8335…2913");
    expect(rows[0]!.textContent).toContain("Base");
    expect(rows[0]!.textContent).toContain("$61.2B");
    // A lookalike never shows the ticker it copies as its mark.
    expect(rows[2]!.querySelector('[data-token-mark="generic"]')).toBeNull();
    expect(container.textContent).toContain("Type to search tokens");
  });

  it("says when the search is still running or unavailable", () => {
    const props = {
      pickerId: "p",
      pickerRef: { current: null },
      visibleGroups: [],
      highlighted: -1,
      onHighlight: () => {},
      onSelect: () => {},
      agents: true,
      trigger: "$" as const,
    };
    const view = render(<CapabilityPicker {...props} tokenStatus="loading" />);
    expect(view.getByRole("status").textContent).toBe("Searching tokens…");
    view.rerender(<CapabilityPicker {...props} tokenStatus="failed" />);
    expect(view.getByRole("status").textContent).toBe(
      "Token search unavailable",
    );
    // A bare "$" the search has nothing for asks for a symbol.
    view.rerender(<CapabilityPicker {...props} tokenStatus="ready" />);
    expect(view.getByRole("status").textContent).toBe(
      "Type a token's symbol or address",
    );
    view.rerender(
      <CapabilityPicker {...props} tokenStatus="ready" query="ZZZ" />,
    );
    expect(view.getByRole("status").textContent).toBe("No matching tokens");
  });
});

describe("useTokenResults", () => {
  it("asks once typing pauses, cancels the stale request, and reuses a query", async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const search = vi.fn<TokenSearch>((params, signal) => {
      signals.push(signal);
      return Promise.resolve(
        parseTokenSearch(FIXTURE).filter((row) =>
          row.symbol.startsWith(params.q.toUpperCase()),
        ),
      );
    });
    const { result, rerender } = renderHook(
      ({ query, chain }: { query: string | null; chain?: string }) =>
        useTokenResults(query, chain, search, 150),
      {
        initialProps: { query: "U" } as {
          query: string | null;
          chain?: string;
        },
      },
    );
    expect(result.current.status).toBe("loading");
    rerender({ query: "US" });
    rerender({ query: "USD" });
    expect(search).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0]![0]).toEqual({
      q: "USD",
      chain: undefined,
      limit: 8,
    });
    expect(result.current.status).toBe("ready");
    expect(result.current.items.map((item) => item.label)).toEqual([
      "USDC",
      "USDC",
    ]);

    // A slow request whose query moved on is cancelled and never lands.
    search.mockImplementationOnce((_params, signal) => {
      signals.push(signal);
      return new Promise((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(new Error("abort"))),
      );
    });
    rerender({ query: "S", chain: "eip155:8453" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls[1]![0].chain).toBe("eip155:8453");
    rerender({ query: "USD" });
    expect(signals[1]!.aborted).toBe(true);
    // "USD" was answered before: no new request, no wait.
    await act(async () => {});
    expect(result.current.status).toBe("ready");
    expect(search).toHaveBeenCalledTimes(2);

    rerender({ query: null });
    expect(result.current.status).toBe("idle");
  });

  it("reports a failed search", async () => {
    vi.useFakeTimers();
    const search = vi.fn<TokenSearch>(() => Promise.reject(new Error("404")));
    const { result } = renderHook(() =>
      useTokenResults("PEPE", undefined, search, 150),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    expect(result.current.status).toBe("failed");
  });
});
