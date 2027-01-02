import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import {
  AomiPortfolio,
  type PortfolioResponse,
  type PortfolioUpdate,
} from "@aomi-labs/client";
import { swap } from "@/test/history";
import { holdings } from "@/test/holdings";
import { emptyFixtureWallet } from "@/test/portfolio";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import {
  onCapabilityMentionRequest,
  type CapabilityMentionRequest,
} from "@/composer/capability-composer/model";
import { tokenGroups } from "./model";
import {
  FrameNavigationProvider,
  useFrameNavigation,
} from "@/frame/navigation";
import {
  PortfolioProvider,
  usePortfolio,
  type PortfolioContextValue,
} from "./portfolio-context";

type Call = {
  addresses: readonly string[];
  stored: boolean;
  confirmed?: boolean;
  revision?: string;
  signal?: AbortSignal;
  resolve: (response: PortfolioUpdate) => void;
  reject: (error: Error) => void;
};
/** The SDK polls a running fresh read this often. */
const STAGE_POLL_MS = 1_500;

let calls: Call[] = [];
let owner: string | null = null;
let runtime: {
  commits: {
    commit_id: string;
    state: string;
    continuation?: { state: string };
    service_receipt?: {
      request_id: string;
      status: string;
      portfolio_changed: boolean;
    };
  }[];
  events?: {
    event_id: string;
    type: string;
    tool_name: string;
    result: unknown;
    occurred_at: number;
  }[];
} = {
  commits: [],
};

/** The SDK's own `refresh` over requests the test answers. */
class TestPortfolio extends AomiPortfolio {
  constructor() {
    super(() => Promise.reject(new Error("unexpected request")));
  }
  private ask<T extends PortfolioUpdate>(
    addresses: readonly string[],
    read: Pick<Call, "stored" | "confirmed" | "revision" | "signal">,
  ) {
    // The SDK sends nothing for an empty set of wallets.
    if (!addresses.length)
      return Promise.resolve({ wallets: [], revision: "" } as unknown as T);
    return new Promise<T>((resolve, reject) =>
      calls.push({
        ...read,
        addresses,
        resolve: resolve as Call["resolve"],
        reject,
      }),
    );
  }
  override get: AomiPortfolio["get"] = (query, options) =>
    this.ask(query.wallets, {
      ...options,
      stored: !!query.stored,
      confirmed: query.confirmed,
    });
  override poll: AomiPortfolio["poll"] = (wallets, revision, options) =>
    this.ask(wallets, { ...options, stored: true, revision });
  override priceHistory = vi.fn(async () => ({}) as never);
  override positionDetails = vi.fn(async () => ({ fee: 0.25 }));
  override chooseToken = vi.fn(async () => {});
}
const aomi = { portfolio: new TestPortfolio() };
vi.mock("@/account/transport", () => ({ useAomi: () => aomi }));
const kit = {
  isReady: true,
  accountStatus: "ready",
  wallets: [] as WalletRow[],
};
const frame = {};
vi.mock("@/wallet/context", () => ({ useAomiWalletKit: () => kit }));
vi.mock("@/composer/capability-composer/catalog", async (original) => ({
  ...(await original<
    typeof import("@/composer/capability-composer/catalog")
  >()),
  usePackagePickerItems: () => [
    { kind: "package", id: "aomi/hyperliquid", label: "Hyperliquid" },
  ],
}));
vi.mock("@aomi-labs/react", () => ({
  getChainInfo: () => undefined,
  useAomiDisplayCache: () =>
    owner
      ? { client: frame, scope: { account: { kind: "user", id: owner } } }
      : null,
  useOptionalAomiRuntime: () => ({
    ...runtime,
    createThread: async () => "draft",
  }),
}));

const base = holdings.wallets[0]!;

/** An age in seconds past which opening the page reads again. */
const OLD = 5 * 60 + 1;

/** `addresses`' answer: every chain read `ageS` ago with `coverage`. */
const answer = (
  addresses: string[],
  coverage: "full" | "partial",
  ageS = 0,
): PortfolioResponse => ({
  wallets: addresses.map((wallet) => ({
    ...base,
    wallet,
    chains: base.chains.map((chain) => ({
      ...chain,
      coverage,
      updated_at: Math.floor(Date.now() / 1000) - ageS,
    })),
  })),
});

let ctx: PortfolioContextValue;
let go: (name: "portfolio" | "chat") => void;
function Probe() {
  ctx = usePortfolio();
  const { navigate } = useFrameNavigation();
  go = (name) => navigate({ name });
  return null;
}
const tree = () => (
  <FrameNavigationProvider>
    <PortfolioProvider>
      <Probe />
    </PortfolioProvider>
  </FrameNavigationProvider>
);
const mount = () => render(tree());

/** Settles `call` and lets the provider act on it. */
const settle = async (call: Call | undefined, response: PortfolioUpdate) => {
  await act(async () => call!.resolve(response));
};

const A = "0x00000000000000000000000000000000000000a1";

/** Opens Portfolio for `A` with `commits`; the result swaps them in. */
const openWith = async (commits: typeof runtime.commits) => {
  runtime = { commits };
  const view = mount();
  act(() => ctx.watch(A));
  act(() => go("portfolio"));
  await settle(calls[0], answer([A], "full"));
  return (next: typeof runtime.commits) => {
    runtime = { commits: next };
    view.rerender(tree());
  };
};
const B = "0x00000000000000000000000000000000000000b2";

beforeEach(() => {
  owner = null;
  kit.isReady = true;
  kit.accountStatus = "ready";
  kit.wallets = [];
  calls = [];
  runtime = { commits: [] };
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("portfolio reads across wallet changes", () => {
  it("shares current charts, expires old prices and bounds retained history", async () => {
    mount();
    const read = (asset: string) => ctx.history(asset, "30d");
    const first = read("eth");
    expect(read("eth")).toBe(first);
    await first;
    vi.setSystemTime(Date.now() + 301_000);
    const fresh = read("eth");
    expect(fresh).not.toBe(first);
    for (let i = 0; i < 32; i++) await read(String(i));
    expect(read("eth")).not.toBe(fresh);
    aomi.portfolio.priceHistory.mockRejectedValueOnce(new Error("offline"));
    await expect(read("btc")).rejects.toThrow("offline");
    await expect(read("btc")).resolves.toEqual({});
  });

  it("reads a position's details once per key and span", async () => {
    mount();
    const first = ctx.details("vault", "30d");
    expect(ctx.details("vault", "30d")).toBe(first);
    await expect(first).resolves.toEqual({ fee: 0.25 });
    await ctx.details("vault", "7d");
    expect(aomi.portfolio.positionDetails.mock.calls).toEqual([
      [{ key: "vault", span: "30d" }],
      [{ key: "vault", span: "7d" }],
    ]);
  });

  it("keeps an offline linked wallet actionable and tags only an unambiguous account", async () => {
    owner = "drafts";
    kit.wallets = [A, B].map((address, i) => ({
      address,
      key: address,
      family: "evm",
      brand: "Rabby",
      kind: "external",
      linked: true,
      linkedWalletId: String(i + 1),
      connected: false,
      operating: false,
      actions: [],
      state: "offline",
      reason: "disconnected",
    }));
    mount();
    act(() => go("portfolio"));
    const sample = answer([A, B], "full");
    for (const wallet of sample.wallets) {
      wallet.packages = wallet.packages.map((pkg) => ({
        ...pkg,
        positions: pkg.positions.map((position) => ({
          ...position,
          key: [position.chain, position.contract, wallet.wallet].join("/"),
        })),
      }));
    }
    await settle(calls.at(-1), sample);
    const requests: CapabilityMentionRequest[] = [];
    const stop = onCapabilityMentionRequest(frame, (request) => {
      requests.push(request);
      return true;
    });
    try {
      const both = ctx.positions.filter(
        (row) => row.position.kind === "lending",
      );
      expect(both).toHaveLength(2);
      const row = both.find((item) => item.address === B)!;
      expect(row.wallet).toMatchObject({ addresses: [B], walletIds: ["w_2"] });
      await act(() => ctx.ask([row], "Withdraw from", row.wallet.id));
      expect(requests[0]!.tags).toMatchObject([
        { kind: "position", id: row.position.key },
        {
          kind: "wallet",
          id: "w_2",
          walletIds: ["w_2"],
          label: "Rabby · 0x0000…00b2",
        },
      ]);
      await act(() => ctx.ask(both, "Withdraw from"));
      expect(requests[1]!.text).toBe("Withdraw from");
      expect(requests[1]!.tags).toMatchObject([
        {
          kind: "position",
          label: "Aave",
          positionMembers: both.map((row) => row.position.key),
        },
      ]);
      const eth = ctx.tokens.find((group) => group.symbol === "ETH")!;
      await act(() => ctx.ask(eth, "Swap"));
      expect(requests[2]!.text).toBe("Swap");
      expect(requests[2]!.tags).toMatchObject([{ kind: "token" }]);
      await act(() => ctx.ask([row], "Repay on", "all"));
      expect(requests[3]!.tags).toMatchObject([{ kind: "position" }]);
      const [held] = eth.rows;
      const exchange = tokenGroups([
        {
          ...held!,
          token: { ...held!.token, chain: "service:aomi:hyperliquid:mainnet" },
        },
      ])[0]!;
      await act(() => ctx.ask(exchange));
      expect(requests[4]!.text).toBe("Check my ETH balance on");
      expect(requests[4]!.tags).toMatchObject([
        { kind: "package", id: "aomi/hyperliquid" },
      ]);
      const shared = tokenGroups([held!, exchange.rows[0]!])[0]!;
      await act(() => ctx.ask(shared));
      // The exchange's share adds no tag the person did not pick.
      expect(requests[5]!.text).toBeUndefined();
      expect(requests[5]!.tags).toMatchObject([{ kind: "token" }]);
    } finally {
      stop();
    }
  });

  it("opens the chat that made a transaction, or asks anew once it is gone", async () => {
    owner = "drafts";
    const requests: CapabilityMentionRequest[] = [];
    const stop = onCapabilityMentionRequest(frame, (request) => {
      requests.push(request);
      return true;
    });
    const selectThread = vi.fn();
    const known = vi.fn(() => ({}) as object | undefined);
    Object.assign(runtime, { selectThread, getThreadMetadata: known });
    try {
      mount();
      await act(() => ctx.openChat(swap));
      expect(selectThread).toHaveBeenCalledWith(swap.aomi!.thread_id);
      expect(requests).toHaveLength(0);
      known.mockReturnValue(undefined);
      await act(() => ctx.openChat(swap));
      expect(selectThread).toHaveBeenCalledTimes(1);
      expect(requests[0]!.text).toBe(`Explain transaction ${swap.hash} on`);
    } finally {
      stop();
    }
  });

  it("reads every linked and watched address, however many there are", () => {
    owner = "many";
    const linked = Array.from(
      { length: 12 },
      (_, i) => "0x" + (i + 1).toString(16).padStart(40, "0"),
    );
    kit.wallets = linked.map((address, i) => ({
      address,
      key: address,
      family: "evm",
      brand: "Rabby",
      kind: "external",
      linked: true,
      linkedWalletId: String(i + 1),
      connected: false,
      operating: false,
      actions: [],
      state: "offline",
      reason: "disconnected",
    }));
    mount();
    act(() => {
      expect(ctx.watch(A)).toBeNull();
    });
    act(() => go("portfolio"));
    expect(calls.at(-1)!.addresses).toEqual([...linked, A]);
  });

  it("remembers watches only for their signed-in account", () => {
    owner = "alice";
    const view = mount();
    const switchTo = (account: string | null) => {
      owner = account;
      view.rerender(tree());
    };
    expect(ctx.watch("not a wallet")).toMatch(/address/);
    expect(ctx.watch("A".repeat(32))).toMatch(/address/);
    act(() => {
      ctx.watch(A);
    });
    expect(ctx.watch(A.replace("a1", "A1"))).toMatch(/already/);
    switchTo("bob");
    expect(ctx.wallets).toEqual([]);
    switchTo(null);
    act(() => {
      ctx.watch(B);
    });
    switchTo("alice");
    expect(ctx.wallets).toEqual([{ id: `watch:${A}`, addresses: [A] }]);
    act(() => ctx.unwatch(A.replace("a1", "A1")));
    switchTo(null);
    expect(ctx.wallets).toEqual([]);
    switchTo("alice");
    expect(ctx.wallets).toEqual([]);
  });

  it("keeps the chat inside it when the account changes, and drops the last one's holdings", async () => {
    owner = "alice";
    const tree = () => (
      <FrameNavigationProvider>
        <PortfolioProvider>
          <Probe />
          <input aria-label="Draft" />
        </PortfolioProvider>
      </FrameNavigationProvider>
    );
    const view = render(tree());
    const draft = view.getByLabelText("Draft");
    act(() => {
      ctx.watch(A);
    });
    act(() => go("portfolio"));
    await settle(calls.at(-1), answer([A], "full"));
    expect(ctx.data?.wallets).toHaveLength(1);
    act(() => void ctx.refresh());
    const late = calls.at(-1);

    owner = "bob";
    view.rerender(tree());
    expect(view.getByLabelText("Draft")).toBe(draft);
    expect(ctx.wallets).toEqual([]);
    await settle(late, answer([A], "full"));
    expect(ctx.data?.wallets ?? []).toEqual([]);
    expect(ctx.status).toBe("ready");
  });

  it("keeps a saved choice undoable when only the counts fail to refresh", async () => {
    owner = "choice-test";
    mount();
    act(() => ctx.watch(A));
    act(() => go("portfolio"));
    const snapshot = answer([A], "full");
    await settle(calls[0], snapshot);
    const token = base.tokens.unverified[0]!;
    const choose = async (choice: "hidden" | null) => {
      let done!: Promise<void>;
      await act(async () => void (done = ctx.chooseToken!(token, choice)));
      return { done, counts: calls.at(-1)! };
    };
    const hide = await choose("hidden");
    await act(async () => {
      hide.counts.reject(new Error("offline"));
      await hide.done;
    });
    expect(ctx.refreshFailed).toBe(true);
    expect(ctx.data).toEqual(snapshot);
    const undo = await choose(null);
    await settle(undo.counts, snapshot);
    expect(ctx.refreshFailed).toBe(false);
    expect(aomi.portfolio.chooseToken.mock.calls).toEqual([
      [token.chain, token.address, "hidden"],
      [token.chain, token.address, null],
    ]);
  });

  it("does not bring a hidden token back from a refresh already under way", async () => {
    owner = "choice-race";
    mount();
    act(() => ctx.watch(A));
    act(() => go("portfolio"));
    await settle(calls[0], answer([A], "full", 86_400));
    const fresh = calls[1]!;
    let done!: Promise<void>;
    await act(async () => {
      done = ctx.chooseToken!(base.tokens.unverified[0]!, "hidden");
    });
    const chosen = { ...answer([A], "full"), revision: "chosen" };
    await settle(calls.at(-1), chosen);
    await done;
    await settle(fresh, { ...answer([A], "full"), revision: "before" });
    expect(ctx.data?.revision).toBe("chosen");
    await settle(calls.at(-1), { ...chosen, revision: "after" });
    expect(ctx.data?.revision).toBe("after");
  });

  it("keeps a recent complete inventory when only position readers are absent", async () => {
    mount();
    act(() => ctx.watch(A));
    act(() => go("portfolio"));
    const snapshot = answer([A], "partial");
    for (const wallet of snapshot.wallets)
      for (const chain of wallet.chains) chain.balances_only = true;
    await settle(calls[0], snapshot);
    expect(calls).toHaveLength(1);
    expect(ctx.updating).toBe(false);
  });

  it("checks the stored revision when a fresh portfolio is reopened", async () => {
    mount();
    act(() => {
      ctx.watch(A);
    });
    act(() => go("portfolio"));
    await settle(calls[0], { ...answer([A], "full"), revision: "r1" });
    act(() => go("chat"));
    act(() => go("portfolio"));
    expect(calls[1]).toMatchObject({ stored: true, revision: "r1" });
    await settle(calls[1], { ...answer([A], "full"), revision: "r2" });
    expect(ctx.data?.revision).toBe("r2");
    expect(calls).toHaveLength(2);
  });

  it("drops the spinner of the last wallets' read and lets refresh run", async () => {
    mount();
    act(() => ctx.watch(A));
    act(() => go("portfolio"));
    await settle(calls[0], answer([A], "partial", OLD));
    // A's fresh read is running.
    expect(calls[1]).toMatchObject({ addresses: [A], stored: false });
    expect(ctx.updating).toBe(true);
    act(() => ctx.watch(B));
    expect(calls[2]).toMatchObject({ addresses: [A, B], stored: true });
    // The new set's stored answer is full and fresh: no fresh read.
    const fresh = answer([A, B], "full");
    await settle(calls[2], fresh);
    expect(calls).toHaveLength(3);
    expect(ctx.updating).toBe(false);
    expect(ctx.data?.wallets.map((w) => w.wallet)).toEqual([A, B]);
    // A's late answer never lands.
    await settle(calls[1], answer([A], "full"));
    expect(ctx.data?.wallets.map((w) => w.wallet)).toEqual([A, B]);
    expect(ctx.updating).toBe(false);
    let refreshed = false;
    act(() => {
      refreshed = ctx.refresh();
    });
    expect(refreshed).toBe(true);
  });

  it("never starts the last wallets' fresh read from their stored answer", async () => {
    mount();
    act(() => ctx.watch(A));
    act(() => go("portfolio"));
    act(() => ctx.watch(B));
    expect(calls.map((c) => c.addresses)).toEqual([[A], [A, B]]);
    // A's stored answer arrives late and partial.
    await settle(calls[0], answer([A], "partial", OLD));
    await settle(calls[1], answer([A, B], "full"));
    expect(calls).toHaveLength(2);
  });
});

describe("when the stored answer is enough", () => {
  it("does not settle the empty adapter or the previous set of addresses", async () => {
    kit.isReady = false;
    const view = mount();
    act(() => go("portfolio"));
    expect(ctx.status).toBe("loading");
    kit.isReady = true;
    kit.accountStatus = "loading";
    view.rerender(tree());
    expect(ctx.status).toBe("loading");
    kit.accountStatus = "ready";
    act(() => ctx.watch(A));
    expect(ctx.status).toBe("loading");
    await settle(calls[0], answer([A], "partial", OLD));
    expect(ctx.status).toBe("ready");
    expect(ctx.updating).toBe(true);
    await settle(calls[1], answer([A], "full"));
    expect(ctx.status).toBe("ready");
  });

  it.each([
    ["answered in part", { coverage: "partial" }, 1],
    ["failed", { coverage: "failed" }, 2],
    ["is still in stages", { coverage: "partial", stage: "rest" }, 2],
  ] as const)(
    "reads a young answer again only when needed: a chain that %s",
    async (_, chain, reads) => {
      mount();
      act(() => ctx.watch(A));
      act(() => go("portfolio"));
      const stored = answer([A], "full", 5);
      Object.assign(stored.wallets[0]!.chains[0]!, chain);
      await settle(calls[0], stored);
      expect(calls).toHaveLength(reads);
    },
  );

  it("rechecks the age when the page opens again", async () => {
    mount();
    act(() => ctx.watch(A));
    act(() => go("portfolio"));
    await settle(calls[0], answer([A], "full", 5));
    expect(calls).toHaveLength(1);
    act(() => go("chat"));
    act(() => go("portfolio"));
    expect(calls).toHaveLength(1);
    act(() => go("chat"));
    vi.setSystemTime(Date.now() + OLD * 1000);
    act(() => go("portfolio"));
    expect(calls[1]).toMatchObject({ addresses: [A], stored: false });
  });

  it.each(["stored", "fresh"])(
    "restarts after a receipt during the %s request",
    async (phase) => {
      runtime = { commits: [{ commit_id: "receipt", state: "submitted" }] };
      const view = mount();
      act(() => {
        ctx.watch(A);
      });
      act(() => go("portfolio"));
      if (phase === "fresh")
        await settle(calls[0], answer([A], "partial", OLD));
      const old = calls.at(-1)!;
      runtime = { commits: [{ commit_id: "receipt", state: "confirmed" }] };
      view.rerender(tree());
      const confirmed = calls.at(-1)!;
      expect(old.signal?.aborted).toBe(true);
      expect(confirmed).toMatchObject({
        stored: false,
        confirmed: true,
        addresses: [A],
      });
      await settle(old, at([A], "done", "stale"));
      expect(calls.at(-1)).toBe(confirmed);
      expect(confirmed.signal?.aborted).toBe(false);
      await settle(confirmed, at([A], "done", "new"));
      expect(ctx.data?.wallets[0]?.tokens.valued[0]?.symbol).toBe("new");
    },
  );

  it("refreshes once per settlement revision even with no signing transition", async () => {
    const view = mount();
    act(() => ctx.watch(A));
    act(() => go("portfolio"));
    await settle(calls[0], answer([A], "full"));
    let seq = 0;
    const rerender = (
      tool_name: string,
      request_id = "one",
      status = "filled",
      age = 0,
    ) => {
      runtime = {
        commits: [],
        events: [
          {
            type: "tool_complete",
            event_id: String(++seq),
            tool_name,
            result: {
              request_id,
              status,
              portfolio_changed: tool_name === "check_receipt",
            },
            occurred_at: Date.now() / 1000 - age,
          },
        ],
      };
      view.rerender(tree());
    };
    rerender("unrelated_submit");
    expect(calls).toHaveLength(1);
    rerender("check_receipt");
    expect(calls[1]).toMatchObject({
      stored: false,
      confirmed: true,
      addresses: [A],
    });
    // Another thread, then a receipt-only poll of the first trade.
    rerender("check_receipt", "old", "filled", 120);
    rerender("check_receipt", "absent", "not_dispatched");
    rerender("check_receipt");
    expect(calls).toHaveLength(2);
    rerender("check_receipt", "two", "pending");
    rerender("check_receipt", "two", "filled");
    expect(calls).toHaveLength(4);
  });

  it("refreshes again when an already signed action settles without a model tool", async () => {
    const signed = { commit_id: "a", state: "confirmed" };
    const update = await openWith([
      { ...signed, continuation: { state: "pending" } },
    ]);
    update([{ ...signed, continuation: { state: "completed" } }]);
    expect(calls[1]).toMatchObject({
      stored: false,
      confirmed: true,
      addresses: [A],
    });
  });

  it("refreshes once per status of a commit's own receipt", async () => {
    const receipt = (status: string) => [
      {
        commit_id: "r",
        state: "confirmed",
        service_receipt: { request_id: "r", status, portfolio_changed: true },
      },
    ];
    const update = await openWith([{ commit_id: "r", state: "submitted" }]);
    update(receipt("filled"));
    expect(calls[1]).toMatchObject({ stored: false, confirmed: true });
    update(receipt("filled"));
    expect(calls).toHaveLength(2);
    update(receipt("closed"));
    expect(calls).toHaveLength(3);
  });

  it("reads fresh after a transaction of this chat confirms", async () => {
    runtime = { commits: [{ commit_id: "c1", state: "submitted" }] };
    const view = mount();
    act(() => ctx.watch(A));
    act(() => go("portfolio"));
    await settle(calls[0], answer([A], "full"));
    expect(calls).toHaveLength(1);
    act(() => go("chat"));
    runtime = { commits: [{ commit_id: "c1", state: "confirmed" }] };
    view.rerender(tree());
    act(() => go("portfolio"));
    expect(calls[1]).toMatchObject({ addresses: [A], stored: false });
  });
});

/** `answer` with every chain at `stage`. */
const at = (
  addresses: string[],
  stage: "known" | "first_page" | "rest" | "done",
  symbol = "ETH",
): PortfolioResponse => {
  const read = answer(addresses, stage === "done" ? "full" : "partial");
  return {
    wallets: read.wallets.map((wallet) => ({
      ...wallet,
      tokens: {
        ...wallet.tokens,
        valued: wallet.tokens.valued.map((t, i) =>
          i === 0 ? { ...t, symbol } : t,
        ),
      },
      chains: wallet.chains.map((chain) => ({ ...chain, stage })),
    })),
  };
};

describe("a fresh read landing in stages", () => {
  beforeEach(() => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  });
  const tick = async () => {
    await act(async () => {
      vi.advanceTimersByTime(STAGE_POLL_MS);
    });
  };
  const storedCalls = () => calls.filter((c) => c.stored);

  it("shows a partial cache while the ten-address refresh is still pending", async () => {
    mount();
    const addresses = Array.from(
      { length: 10 },
      (_, i) => "0x" + (i + 1).toString(16).padStart(40, "0"),
    );
    for (const address of addresses) act(() => ctx.watch(address));
    act(() => go("portfolio"));
    const cached = answer(addresses, "partial", OLD);
    await settle(calls[0], cached);
    expect(calls[1]).toMatchObject({ stored: false, addresses });
    expect(ctx.status).toBe("ready");
    expect(ctx.data).toBe(cached);
    expect(ctx.updating).toBe(true);
    await tick();
    await settle(calls[2], at(addresses, "first_page", "NEW"));
    expect(ctx.data?.wallets[0]?.tokens.valued[0]?.symbol).toBe("NEW");
    expect(ctx.updating).toBe(true);
    expect(ctx.status).toBe("ready");
  });

  it("reveals the first nonempty poll even before the fresh request answers", async () => {
    mount();
    act(() => ctx.watch(A));
    act(() => go("portfolio"));
    await settle(calls[0], {
      wallets: answer([A], "partial", OLD).wallets.map(emptyFixtureWallet),
    });
    expect(ctx.status).toBe("loading");
    await tick();
    await settle(calls[2], at([A], "known", "FIRST"));
    expect(ctx.status).toBe("ready");
    expect(ctx.updating).toBe(true);
    expect(ctx.data?.wallets[0]?.tokens.valued[0]?.symbol).toBe("FIRST");
  });

  it("retains the snapshot by identity on an unchanged revision and polls until complete", async () => {
    mount();
    act(() => {
      ctx.watch(A);
    });
    act(() => go("portfolio"));
    await settle(calls[0], answer([A], "partial", OLD));
    await tick();
    await settle(calls[2], { ...at([A], "known"), revision: "r1" });
    const original = ctx.data;
    await tick();
    expect(calls[3]).toMatchObject({ stored: true, revision: "r1" });
    await settle(calls[3], { unchanged: true, revision: "r1" });
    expect(ctx.data).toBe(original);
    await settle(calls[1], { ...at([A], "rest"), revision: "r2" });
    await tick();
    expect(calls[4]).toMatchObject({ stored: true, revision: "r2" });
    await settle(calls[4], { ...at([A], "done"), revision: "r3" });
    expect(ctx.updating).toBe(false);
  });

  it("keeps the last snapshot through a failed poll", async () => {
    mount();
    act(() => ctx.watch(A));
    act(() => go("portfolio"));
    await settle(calls[0], answer([A], "partial", OLD));
    await settle(calls[1], at([A], "rest"));
    const shown = ctx.data;
    await tick();
    await act(async () => calls[2]!.reject(new Error("offline")));
    expect(ctx.data).toBe(shown);
    expect(ctx.refreshFailed).toBe(false);
    await tick();
    await settle(calls[3], at([A], "done", "DONE"));
    expect(ctx.data?.wallets[0]!.tokens.valued[0]!.symbol).toBe("DONE");
    expect(ctx.updating).toBe(false);
  });

  it("re-reads stored while stages land and stops once the read is done", async () => {
    mount();
    act(() => ctx.watch(A));
    act(() => go("portfolio"));
    await settle(calls[0], answer([A], "partial", OLD));
    expect(calls[1]).toMatchObject({ stored: false });
    expect(ctx.updating).toBe(true);
    // The fresh request runs: stored is read again every 1.5 s.
    await tick();
    expect(calls[2]).toMatchObject({ stored: true, addresses: [A] });
    await settle(calls[2], at([A], "first_page", "STAGE1"));
    expect(ctx.data?.wallets[0]!.tokens.valued[0]!.symbol).toBe("STAGE1");
    // The fresh answer lands after stage 2; the background stage goes on.
    await settle(calls[1], at([A], "rest", "STAGE2"));
    expect(ctx.updating).toBe(true);
    await tick();
    expect(calls[3]).toMatchObject({ stored: true });
    await settle(calls[3], at([A], "done", "DONE"));
    expect(ctx.data?.wallets[0]!.tokens.valued[0]!.symbol).toBe("DONE");
    expect(ctx.updating).toBe(false);
    // Done: no more re-reads.
    await tick();
    await tick();
    expect(calls).toHaveLength(4);
  });

  it("never lands a stored re-read started before the fresh answer", async () => {
    mount();
    act(() => ctx.watch(A));
    act(() => go("portfolio"));
    await settle(calls[0], answer([A], "partial", OLD));
    await tick();
    const early = calls[2]!;
    await settle(calls[1], at([A], "rest", "FRESH"));
    await settle(early, at([A], "known", "OLDER"));
    expect(ctx.data?.wallets[0]!.tokens.valued[0]!.symbol).toBe("FRESH");
  });

  it("finishes a staged read after the page closes", async () => {
    mount();
    act(() => ctx.watch(A));
    act(() => go("portfolio"));
    await settle(calls[0], answer([A], "partial", OLD));
    await settle(calls[1], at([A], "rest"));
    act(() => go("chat"));
    await tick();
    act(() => go("portfolio"));
    // Opening again joins the read that runs.
    expect(calls).toHaveLength(3);
    await settle(calls[2], at([A], "done", "DONE"));
    expect(ctx.data?.wallets[0]!.tokens.valued[0]!.symbol).toBe("DONE");
    await tick();
    expect(calls).toHaveLength(3);
  });

  it("ignores the last wallet's stages after a wallet switch", async () => {
    mount();
    act(() => ctx.watch(A));
    act(() => go("portfolio"));
    await settle(calls[0], answer([A], "partial", OLD));
    await settle(calls[1], at([A], "rest"));
    await tick();
    const late = calls[2]!;
    expect(late).toMatchObject({ stored: true, addresses: [A] });
    act(() => ctx.watch(B));
    expect(late.signal?.aborted).toBe(true);
    const fresh = answer([A, B], "full");
    await settle(calls[3], fresh);
    expect(ctx.data?.wallets.map((w) => w.wallet)).toEqual([A, B]);
    // A's late stage never lands, and no re-read runs for A any more.
    await settle(late, at([A], "rest", "A-LATE"));
    expect(ctx.data?.wallets.map((w) => w.wallet)).toEqual([A, B]);
    await tick();
    const after = storedCalls().slice(storedCalls().indexOf(late) + 1);
    expect(after.every((c) => c.addresses.length === 2)).toBe(true);
  });
});
