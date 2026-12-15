import { act, cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CapabilityPicker } from "./picker";
import { traceIcon } from "@/thread/trace-icons";
import { parseTokenSearch } from "@aomi-labs/client/trace";
import {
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
      symbol: "USDC",
      name: "USD Coin",
      icon: "token:usdc",
      deployments: [
        {
          chain: "eip155:8453",
          address: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
        },
        {
          chain: "solana:mainnet-beta",
          address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        },
        {
          chain: "eip155:1",
          address: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
        },
        {
          chain: "eip155:10",
          address: "0x0b2c639c533813f4aa9d7837caf62653d097ff85",
        },
        {
          chain: "eip155:137",
          address: "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359",
        },
      ],
    },
    {
      symbol: "USDT",
      name: "Tether USD with a name long enough to truncate",
      icon: null,
      deployments: [
        {
          chain: "eip155:1",
          address: "0xdac17f958d2ee523a2206206994597c13d831ec7",
        },
      ],
    },
    { symbol: "NODEPLOY", deployments: [] },
  ],
};

const pickerProps = {
  pickerId: "p",
  pickerRef: { current: null },
  highlighted: 0,
  onHighlight: () => {},
  onSelect: () => {},
  agents: true,
  trigger: "$" as const,
  tokenStatus: "ready" as const,
};

describe("parseTokenSearch", () => {
  it("reads one row per asset and drops one without a deployment", () => {
    const rows = parseTokenSearch(FIXTURE);
    expect(rows.map((row) => row.symbol)).toEqual(["USDC", "USDT"]);
    expect(rows[0]!.deployments).toHaveLength(5);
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

  it("keeps every deployment on the row for the hint", () => {
    const [usdc] = parseTokenSearch(FIXTURE).map((row) => tokenPickerItem(row));
    expect(usdc!.id).toBe(
      "eip155:8453/0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
    );
    expect(usdc!.deployments).toHaveLength(5);
    expect(usdc!.ChainMark).toBeUndefined();
  });
});

describe("token picker rows", () => {
  it("shows mark, symbol, name and up to three chain logos then +N", () => {
    const items = parseTokenSearch(FIXTURE).map((row) => tokenPickerItem(row));
    const { container } = render(
      <CapabilityPicker
        {...pickerProps}
        visibleGroups={[{ kind: "token", label: "Tokens", items }]}
      />,
    );
    const rows = [...container.querySelectorAll('[role="option"]')];
    expect(rows).toHaveLength(2);
    const usdc = rows[0]!;
    expect(usdc.textContent).toBe("USDCUSD Coin+2");
    const stack = usdc.querySelector("[aria-label^='On ']")!;
    expect(stack.getAttribute("aria-label")).toBe(
      "On Base, Solana, Ethereum, Optimism, Polygon",
    );
    expect(stack.querySelectorAll("svg")).toHaveLength(3);
    // No address, badge or market cap.
    expect(usdc.textContent).not.toContain("0x");
    expect(
      rows[1]!.querySelector('[data-token-mark="generic"]'),
    ).not.toBeNull();
    expect(container.textContent).toContain(
      "Type a symbol or name to search tokens",
    );
  });

  it("shows the tagged chain's chip and the short address when scoped", () => {
    const [usdc] = parseTokenSearch(FIXTURE);
    const scoped = tokenPickerItem(
      { ...usdc!, deployments: usdc!.deployments.slice(0, 1) },
      true,
    );
    const { container } = render(
      <CapabilityPicker
        {...pickerProps}
        visibleGroups={[{ kind: "token", label: "Tokens", items: [scoped] }]}
      />,
    );
    const row = container.querySelector('[role="option"]')!;
    expect(row.textContent).toContain("0x8335…2913");
    expect(row.querySelector('[data-chip="chain"]')?.textContent).toBe("Base");
    expect(row.querySelector("[aria-label^='On ']")).toBeNull();
  });

  it("shows a native coin on a tagged chain as the chain chip alone", () => {
    const [eth] = parseTokenSearch({
      results: [
        {
          symbol: "ETH",
          name: "Ether",
          icon: "token:weth",
          deployments: [{ chain: "eip155:8453", address: "native" }],
        },
      ],
    });
    const item = tokenPickerItem(eth!, true);
    expect(item.id).toBe("eip155:8453/native");
    // The icon key draws as a trace row draws ETH.
    expect(item.Icon).toBe(
      traceIcon("token:weth", undefined, { symbol: "ETH" }),
    );
    const { container } = render(
      <CapabilityPicker
        {...pickerProps}
        visibleGroups={[{ kind: "token", label: "Tokens", items: [item] }]}
      />,
    );
    const row = container.querySelector('[role="option"]')!;
    expect(row.textContent).toBe("ETHEtherBase");
    expect(row.textContent).not.toContain("native");
  });

  it("says when the search is still running or unavailable", () => {
    const props = { ...pickerProps, visibleGroups: [], highlighted: -1 };
    const view = render(<CapabilityPicker {...props} tokenStatus="loading" />);
    expect(view.getByRole("status").textContent).toBe("Searching tokens…");
    view.rerender(<CapabilityPicker {...props} tokenStatus="failed" />);
    expect(view.getByRole("status").textContent).toBe(
      "Token search unavailable",
    );
    view.rerender(<CapabilityPicker {...props} tokenStatus="ready" />);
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
      "USDT",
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
