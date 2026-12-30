import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { AomiClient, type PortfolioResponse } from "@aomi-labs/client";
import { portfolioView } from "./model";
import { apiLoader } from "./source";
import { holdings as response } from "@/test/holdings";
import { emptyFixtureWallet, FIXTURE_WALLETS } from "@/test/portfolio";
import type { PortfolioContextValue } from "./portfolio-context";
import { PortfolioPage } from "./portfolio-page";
import { ShowMoreButton } from "./parts";

/** The fixture with Arbitrum and Optimism not read yet. */
const reading: PortfolioResponse = {
  wallets: response.wallets.map((wallet) => ({
    ...wallet,
    chains: wallet.chains.map((chain) =>
      ["eip155:42161", "eip155:10"].includes(chain.chain)
        ? { ...chain, stage: "known" as const, coverage: "unread" as const }
        : chain,
    ),
  })),
};

function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
}
function ledger() {
  click("Portfolio settings");
  click("Ledger");
}
let api: Partial<PortfolioContextValue> = {};
afterEach(() => {
  api = {};
});
let data = response;
let busy = { refreshing: false, updating: false };
vi.mock("./portfolio-context", () => ({
  usePortfolio: (): Partial<PortfolioContextValue> => ({
    data,
    all: portfolioView(data, api.wallets ?? FIXTURE_WALLETS, {
      wallet: "all",
      chain: "all",
    }),
    status: "ready",
    wallets: FIXTURE_WALLETS,
    packageNames: new Map(),
    history: async () => ({
      asset: "eip155:1/native",
      span: "30d",
      points: [],
      source: "defillama",
      fetched_at: 1765411260,
    }),
    inventory: async () => ({
      total: 1,
      rows: [
        {
          token: response.wallets[0]!.tokens.suspected_spam[0]!,
          wallet: response.wallets[0]!.wallet,
          choice: null,
        },
      ],
    }),
    chooseToken: null,
    ...api,
    ...busy,
    refreshFailed: false,
    canRefresh: true,
    refresh: () => true,
  }),
}));

describe("one lending market in two wallets", () => {
  const pool = response.wallets[0]!.packages.find((p) =>
    p.positions.some((x) => x.kind === "lending"),
  )!;
  const aave = pool.positions.find((p) => p.kind === "lending")!;
  const usdc = aave.legs.find((leg) => leg.symbol === "USDC")!;
  beforeEach(() => {
    data = {
      wallets: response.wallets.slice(0, 2).map((wallet) => ({
        ...wallet,
        tokens: { valued: [], suspected_spam: [], unverified: [] },
        packages: [
          {
            ...pool,
            positions: [
              {
                ...aave,
                key: "aave/" + wallet.wallet,
                chain: "eip155:8453",
                usd: 0.1,
                known_usd: 0.1,
                health: { debt: false, debt_to_supply: null },
                legs: [
                  {
                    ...usdc,
                    role: "supplied",
                    sign: 1,
                    raw: "100000",
                    amount: 0.1,
                    usd: 0.1,
                  },
                ],
              },
            ],
          },
        ],
      })),
    };
  });

  it("sums before the $1 cutoff and explains partial totals on hover", () => {
    for (const wallet of data.wallets) {
      const position = wallet.packages[0]!.positions[0]!;
      const leg = position.legs[0]!;
      position.legs = [
        { ...leg, usd: 0.5 },
        { ...leg, role: "fees", usd: 0.6 },
        { ...leg, role: "fees", usd: null },
      ];
    }
    render(<PortfolioPage />);
    const header = screen.getByTestId("portfolio-total").closest("header")!;
    expect(header).not.toHaveTextContent("deposited");
    const claimable = within(header).getByText("claimable");
    expect(claimable).toHaveTextContent(/^\$1\.20/);
    expect(claimable).toHaveAttribute(
      "title",
      "Only priced amounts are included",
    );
  });

  it("hides small totals and zeros without hiding the underlying market", () => {
    render(<PortfolioPage />);
    const header = screen.getByTestId("portfolio-total").closest("header")!;
    expect(header).not.toHaveTextContent(/deposited|borrowed|claimable/);
    expect(screen.getByText("0.2 USDC")).toBeVisible();
    expect(screen.getByRole("button", { name: "Positions 1" })).toBeVisible();
    ledger();
    click("Open Aave");
    expect(screen.getByRole("button", { name: "Withdraw" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Ask Aomi" })).toBeVisible();
    click("Assets");
    expect(
      within(screen.getByTestId("portfolio-position-sheet")).getByText(
        "0.2 USDC",
      ),
    ).toBeVisible();
  });

  it.each([null, -0.05, 0])(
    "omits wallet shares for an incomplete, negative or empty distribution (%s)",
    (usd) => {
      data.wallets[0]!.packages[0]!.positions[0]!.usd = usd;
      if (usd === 0) data.wallets[1]!.packages[0]!.positions[0]!.usd = 0;
      render(<PortfolioPage />);
      click("Open Aave");
      const holdings = screen.getByRole("region", { name: "Holdings" });
      expect(within(holdings).getByText("By wallet")).toBeVisible();
      expect(within(holdings).queryByText(/%$/)).toBeNull();
    },
  );

  it("lets a group action draft a request for both linked accounts", () => {
    const ask = vi.fn();
    api = { ask };
    render(<PortfolioPage />);
    click("Open Aave");
    click("Withdraw");
    expect(ask).toHaveBeenCalledWith(
      data.wallets.map(({ wallet }) =>
        expect.objectContaining({ address: wallet }),
      ),
      "Withdraw USDC from",
      "all",
    );
  });

  it("only tags wallets with debt for Repay and excludes watched balances from Withdraw", () => {
    const ask = vi.fn();
    const [watch, linked] = data.wallets;
    const position = linked!.packages[0]!.positions[0]!;
    position.legs.push({ ...usdc, role: "borrowed", sign: -1 });
    api = {
      ask,
      wallets: [
        FIXTURE_WALLETS[1]!,
        { id: "watch:" + watch!.wallet, addresses: [watch!.wallet] },
      ],
    };
    render(<PortfolioPage />);
    for (const [action, text] of [
      ["Repay", "Repay USDC on"],
      ["Withdraw", "Withdraw USDC from"],
    ] as const) {
      click("Open Aave");
      click(action);
      expect(ask).toHaveBeenLastCalledWith(
        [expect.objectContaining({ address: linked!.wallet })],
        text,
        "all",
      );
    }
  });

  it("targets only the linked wallet picked in Holdings", async () => {
    const ask = vi.fn();
    api = {
      ask,
      wallets: FIXTURE_WALLETS.map((wallet, i) =>
        i ? wallet : { ...wallet, walletIds: [] },
      ),
    };
    render(<PortfolioPage />);
    click("Open Aave");
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("By wallet")).toBeVisible();
    expect(within(dialog).getAllByText("50%")).toHaveLength(2);
    click(/^MetaMask/);
    const holdings = screen.getByRole("region", { name: "Holdings" });
    await waitFor(() =>
      expect(within(holdings).getByText("Held on")).toBeVisible(),
    );
    expect(within(holdings).getByText("Base")).toBeVisible();
    expect(within(holdings).getByText("100%")).toBeVisible();
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(
      screen.getByRole("button", { name: "Back to holdings" }),
    ).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
    click("Back to holdings");
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(screen.getByRole("button", { name: /^MetaMask/ })).toHaveFocus();
    click(/^Safe/);
    click("Withdraw");
    const address = data.wallets[1]!.wallet;
    expect(ask).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          address,
          position: expect.objectContaining({ key: "aave/" + address }),
        }),
      ],
      "Withdraw USDC from",
      FIXTURE_WALLETS[1]!.id,
    );
  });

  it("does not switch the action target when a refresh removes the selected wallet", () => {
    const { rerender } = render(<PortfolioPage />);
    click("Open Aave");
    click(/^Safe/);
    expect(screen.getByRole("button", { name: "Withdraw" })).toBeVisible();
    data = { wallets: data.wallets.slice(0, 1) };
    rerender(<PortfolioPage />);
    expect(screen.queryByTestId("portfolio-sheet-actions")).toBeNull();
    click(/^MetaMask/);
    expect(screen.getByRole("button", { name: "Withdraw" })).toBeVisible();
  });
});

describe("portfolio header", () => {
  it("keeps per-chain progress behind the balance details control", () => {
    data = response;
    const page = render(<PortfolioPage />);
    data = reading;
    page.rerender(<PortfolioPage />);
    expect(screen.queryByTestId("portfolio-freshness")).toBeNull();
    click("Balance details");
    expect(screen.getByTestId("portfolio-freshness").textContent).toBe(
      "3 of 5 chains read",
    );
    const details = screen.getByRole("dialog");
    expect(details).toHaveFocus();
    expect(within(details).queryByRole("tooltip")).toBeNull();
    expect(within(details).queryByText("Optimism")).toBeNull();
    fireEvent.click(screen.getByTestId("portfolio-freshness"));
    expect(within(details).getByText("Optimism")).toBeVisible();
    expect(within(details).getByText("Arbitrum")).toBeVisible();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("keeps what is known on screen while chains are read", () => {
    data = response;
    const page = render(<PortfolioPage />);
    data = reading;
    page.rerender(<PortfolioPage />);
    expect(
      screen.getByRole("button", { name: "Refresh portfolio" }),
    ).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("Still reading")).toBeNull();
    expect(screen.queryByLabelText("Reading your wallets")).toBeNull();
    expect(screen.getByRole("heading", { name: /^Tokens/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^Positions/ })).toBeTruthy();
  });

  it("shows a skeleton while the first read is pending", () => {
    api = { status: "loading" };
    data = {
      wallets: reading.wallets.map(emptyFixtureWallet),
    };
    render(<PortfolioPage />);
    expect(screen.getByLabelText("Reading your wallets")).toBeTruthy();
  });

  it("leaves Positions out when there are none, with no line about it", () => {
    data = {
      wallets: response.wallets.map((wallet) => ({ ...wallet, packages: [] })),
    };
    render(<PortfolioPage />);
    expect(screen.getByRole("heading", { name: /^Tokens/ })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /^Positions/ })).toBeNull();
    expect(screen.queryByText(/No positions/)).toBeNull();
  });

  it("opens a counts-only inventory without exposing choices to a guest", async () => {
    const wallet = response.wallets[0]!;
    const token = response.wallets.flatMap((w) => w.tokens.suspected_spam)[0]!;
    data = {
      wallets: [
        {
          ...wallet,
          packages: [],
          total_usd: 0,
          unpriced: 0,
          tokens: { valued: [], unverified: [], suspected_spam: [] },
          chains: [
            {
              ...wallet.chains[0]!,
              chain: token.chain,
              suspected_spam_count: 1,
            },
          ],
        },
      ],
    };
    const inventory = vi.fn(async () => ({
      rows: [
        {
          wallet: wallet.wallet,
          token: { ...token, symbol: "Unknown" },
          choice: null,
        },
      ],
      total: 1,
    }));
    api = { inventory, chooseToken: null };
    render(<PortfolioPage />);
    expect(screen.getByText("No listed holdings")).toBeVisible();
    expect(inventory).not.toHaveBeenCalled();
    click("Balance details");
    fireEvent.click(screen.getByRole("button", { name: /Suspected spam/ }));
    fireEvent.click(await screen.findByText("Unknown"));
    expect(
      screen.getByText(/Sign in to change token visibility/),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Hide" })).toBeNull();
    expect(inventory).toHaveBeenCalledOnce();
  });

  it("does not display zero for a wallet with only unpriced holdings", () => {
    const wallet = response.wallets[0]!;
    data = {
      wallets: [
        {
          ...wallet,
          packages: [],
          total_usd: 0,
          unpriced: 1,
          tokens: {
            valued: [{ ...wallet.tokens.valued[0]!, usd: null, price: null }],
            unverified: [],
            suspected_spam: [],
          },
        },
      ],
    };
    render(<PortfolioPage />);
    expect(screen.queryByText("Incomplete")).toBeNull();
    expect(screen.queryByTestId("portfolio-total")).toBeNull();
    expect(screen.queryByText("$0.00")).toBeNull();
  });

  it("groups vaults with deposits and separates pool principal, claims, staking and debt", () => {
    data = response;
    render(<PortfolioPage />);
    expect(screen.queryByText(/^Updated /)).toBeNull();
    expect(screen.getByText("$1,453.11")).toBeTruthy();
    expect(screen.getByText("claimable")).toBeTruthy();
    expect(screen.getByText("borrowed")).toBeTruthy();
    const header = screen.getByTestId("portfolio-total").closest("header")!;
    for (const [label, amount] of [
      ["deposited", "$76,766.34"],
      ["in pools", "$948.52"],
      ["staked", "$26,303.04"],
      ["pending", "$3,697.93"],
      ["borrowed", "$5,849.55"],
    ] as const) {
      expect(within(header).getByText(label)).toHaveTextContent(amount);
    }
    click("Balance details");
    expect(screen.getByText("Excluded from total")).toBeVisible();
    expect(screen.getByText("Unverified")).toBeTruthy();
    expect(screen.queryByText("Included in total")).toBeNull();
  });

  it("counts dust separately from excluded holdings", () => {
    data = withTokens(1);
    data.wallets[0]!.tokens.valued.at(-1)!.usd = 0.001;
    render(<PortfolioPage />);
    click("Balance details");
    expect(screen.getByText("Included in total")).toBeVisible();
    expect(screen.getByRole("button", { name: /Under \$0.01/ })).toBeVisible();
  });

  it("keeps an unpriced liability out of net worth and calls it out by the total", () => {
    data = {
      wallets: response.wallets.map((wallet) => ({
        ...wallet,
        packages: wallet.packages.map((pkg) => ({
          ...pkg,
          positions: pkg.positions.map((position) =>
            position.kind === "lending"
              ? {
                  ...position,
                  usd: null,
                  known_usd: 999999,
                  legs: position.legs.map((leg) =>
                    leg.sign < 0 ? { ...leg, usd: null } : leg,
                  ),
                }
              : position,
          ),
        })),
      })),
    };
    render(<PortfolioPage />);
    expect(screen.getByText("Known net worth")).toBeVisible();
    expect(screen.queryByText("Incomplete")).toBeNull();
    expect(screen.getByText(/with unpriced debt/)).toBeVisible();
    expect(screen.queryByText("$999,999.00")).toBeNull();
    click("Balance details");
    expect(screen.getByText(/Oldest price /)).toBeVisible();
  });

  it("filters both layouts and keeps the selected section on a layout change", () => {
    data = response;
    render(<PortfolioPage />);
    expect(screen.queryByRole("button", { name: "Select" })).toBeNull();
    const [tile] = opens("portfolio-tokens");
    click(/^Positions 7/);
    expect(section("portfolio-tokens")).not.toBeVisible();
    click(/^All 13/);
    // The same cards come back; they are not built again.
    expect(opens("portfolio-tokens")[0]).toBe(tile);
    click(/^Positions 7/);
    ledger();
    expect(opens("portfolio-ledger")).toHaveLength(7);
    click(/^Tokens 6/);
    expect(opens("portfolio-ledger")).toHaveLength(6);
    click(/^All 13/);
    expect(opens("portfolio-ledger")).toHaveLength(13);
    click("Portfolio settings");
    click("Cards");
    expect(screen.getByTestId("portfolio-tokens")).toBeVisible();
  });

  it("opens the hidden inventory from the layout dropdown", () => {
    data = response;
    render(<PortfolioPage />);
    click("Portfolio settings");
    fireEvent.click(
      within(
        screen.getByRole("dialog", { name: "Portfolio settings" }),
      ).getByText("Hidden tokens"),
    );
    expect(screen.getByTestId("portfolio-hidden-sheet")).toBeVisible();
  });
});

/** The fixture with `extra` more valued tokens, $1 to $extra each. */
function withTokens(extra: number): PortfolioResponse {
  const [first, ...rest] = response.wallets;
  const template = first!.tokens.valued[0]!;
  const valued = Array.from({ length: extra }, (_, i) => ({
    ...template,
    address: `0x${String(i).padStart(40, "0")}`,
    symbol: `T${i + 1}`,
    name: null,
    group: `t${i + 1}`,
    usd: i + 1,
    icon: null,
  }));
  return {
    wallets: [
      {
        ...first!,
        tokens: {
          ...first!.tokens,
          valued: [...first!.tokens.valued, ...valued],
        },
      },
      ...rest,
    ],
  };
}

const section = (id: string) => screen.getByTestId(id);
const opens = (id: string) =>
  within(section(id)).getAllByRole("button", { name: /^Open / });
const showMore = (id: string) =>
  within(section(id)).getByRole("button", { name: /^Show / });

describe("holdings filters", () => {
  function choose(field: string, label: RegExp) {
    const dialog = within(
      screen.getByRole("dialog", { name: "Filter holdings" }),
    );
    fireEvent.click(
      dialog.getByRole("button", { name: new RegExp("^" + field + " ") }),
    );
    fireEvent.click(
      within(dialog.getByRole("group", { name: field })).getByRole("button", {
        name: label,
      }),
    );
  }
  it("keeps the wallet menu open for watching and closes it after a selection", () => {
    data = response;
    render(<PortfolioPage />);
    click("Choose wallet");
    const menu = within(screen.getByRole("dialog", { name: "Choose wallet" }));
    fireEvent.click(menu.getByRole("button", { name: /Watch an address/ }));
    expect(menu.getByLabelText("Address to watch")).toBeTruthy();
    fireEvent.click(menu.getByRole("button", { name: /^MetaMask/ }));
    expect(screen.queryByRole("dialog", { name: "Choose wallet" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Choose wallet" }),
    ).toHaveTextContent("MetaMask");
  });
  it("finds positions by name and keeps the selected market in the Ledger", () => {
    data = response;
    render(<PortfolioPage />);
    click("Filter holdings");
    click("Position All");
    const input = screen.getByLabelText("Search positions");
    fireEvent.change(input, { target: { value: "1419047" } });
    const list = within(screen.getByRole("group", { name: "Position" }));
    expect(list.getAllByRole("button", { pressed: false })).toHaveLength(1);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(opens("portfolio-positions")).toHaveLength(1);
    expect(screen.queryByTestId("portfolio-tokens")).toBeNull();
    click("Filter holdings");
    ledger();
    expect(opens("portfolio-ledger")).toHaveLength(1);
  });
  it("includes pool-only assets and combines filters across both layouts", () => {
    data = response;
    render(<PortfolioPage />);
    click("Filter holdings");
    choose("Token", /^USDT/);
    expect(screen.queryByTestId("portfolio-tokens")).toBeNull();
    expect(opens("portfolio-positions")).toHaveLength(1);
    expect(opens("portfolio-positions")[0]).toHaveAccessibleName(
      "Open WETH / USDT #1419047",
    );
    expect(section("portfolio-positions")).toHaveTextContent("$949.69");
    choose("Protocol", /^Aave/);
    expect(screen.getByText("No holdings match these filters.")).toBeVisible();
    choose("Token", /^All tokens/);
    expect(opens("portfolio-positions")).toHaveLength(1);
    expect(screen.queryByTestId("portfolio-tokens")).toBeNull();
    click("Filter holdings");
    ledger();
    expect(opens("portfolio-ledger")).toHaveLength(1);
  });
  it("joins position legs by deployment and keeps an unrelated ticker separate", () => {
    data = structuredClone(response);
    const pool = data.wallets
      .flatMap((w) => w.packages)
      .flatMap((p) => p.positions)
      .find((p) => p.kind === "concentrated")!;
    for (const leg of pool.legs) if (leg.symbol === "USDT") leg.symbol = "USDC";
    render(<PortfolioPage />);
    click("Filter holdings");
    choose("Token", /^USDC USD Coin/);
    expect(opens("portfolio-tokens")).toHaveLength(1);
    // The grouped wallet asset covers both Ethereum and Base.
    expect(opens("portfolio-positions")).toHaveLength(2);
    expect(screen.queryByText(/#1419047/)).toBeNull();
  });
  it("shares the wallet and chain scope with the header and can clear all", () => {
    data = response;
    render(<PortfolioPage />);
    click("Filter holdings");
    choose("Wallet", /^MetaMask/);
    choose("Held on", /^Ethereum/);
    expect(
      screen.getByRole("button", { name: "Choose wallet" }),
    ).toHaveTextContent("MetaMask");
    expect(
      screen.getByRole("button", { name: "Filter by network" }),
    ).toHaveTextContent("Ethereum");
    choose("Token", /^WETH/);
    expect(opens("portfolio-tokens")).toHaveLength(1);
    expect(opens("portfolio-positions")).toHaveLength(1);
    click("Clear");
    expect(opens("portfolio-tokens")).toHaveLength(6);
    expect(showMore("portfolio-positions")).toHaveTextContent("Show 4 more");
  });
});

// Backend WalletView envelopes with poll_revision. The portfolio_clock test uses
// stored database rows and a fixture ReaderHost. The Market snapshots come from
// service_accounts_publish_whole_and_survive_a_failed_read (in-memory testnet).
describe("stored portfolio", () => {
  afterEach(() => {
    data = response;
    vi.useRealTimers();
  });
  async function replay(state: string, wallets: string[]) {
    const body = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        "../test/portfolio-clock",
        "uc-portfolio-" + state + ".json",
      ),
      "utf8",
    );
    const client = new AomiClient({
      baseUrl: "https://offline.invalid",
      guest: false,
      fetch: async (input) => {
        const url = new URL(
          input instanceof Request ? input.url : String(input),
        );
        expect(url.pathname).toBe("/v1/portfolio");
        expect(url.searchParams.get("stored")).toBe("1");
        expect(url.searchParams.get("wallets")).toBe(wallets.join(","));
        return new Response(body, {
          headers: { "Content-Type": "application/json" },
        });
      },
    });
    const result = await apiLoader(client)(wallets, { stored: true });
    if ("unchanged" in result) throw Error("missing snapshot");
    data = result;
    expect(data.wallets.map((w) => w.wallet)).toEqual(wallets);
    expect(data.revision).toBeTruthy();
  }

  it.each(["service", "service-failed"])(
    "keeps testnet equity separate from position size and P&L (%s)",
    async (state) => {
      const owner = "0x00000000000000000000000000000000000ad071";
      await replay(state, [owner]);
      const inspectService = vi.fn();
      api = {
        wallets: [{ id: owner, name: "Trading", addresses: [owner] }],
        inspectService,
      };
      expect(data.wallets[0].total_usd).toBe(0);
      const perp = data.wallets[0].packages[0].positions[0].perp!;
      // Recorded before a perp named its market.
      Object.assign(perp, { market: "ETH", side: "long", size: 1 });
      // A loss on the venue, with size and margin only from `perp`.
      const pnl = state === "service" ? "+$1.00" : "-$16.43";
      if (state !== "service") perp.unrealized_pnl_usd = -16.43;
      render(<PortfolioPage />);
      expect(screen.queryByTestId("portfolio-total")).toBeNull();
      const balances = within(
        screen.getByRole("list", { name: "Account balances" }),
      );
      expect(balances.getByText("$10.00")).toBeVisible();
      if (state === "service-failed") {
        expect(balances.getByText("Last read")).toBeVisible();
        expect(screen.getByText(/Couldn’t refresh/)).toBeVisible();
      }
      fireEvent.click(balances.getByRole("button"));
      expect(inspectService).toHaveBeenCalledWith(
        expect.objectContaining({
          owner,
          account: "7",
          network: "testnet",
          package: "example/market",
        }),
      );
      expect(opens("portfolio-positions")).toHaveLength(1);
      fireEvent.click(opens("portfolio-positions")[0]);
      const sheet = within(screen.getByTestId("portfolio-position-sheet"));
      expect(sheet.getByText("1 ETH")).toBeVisible();
      expect(screen.getByTestId("portfolio-position-sheet")).toHaveTextContent(
        /Position size\s*Unrealized P&L\s*\$100\.00/,
      );
      expect(sheet.getByText(pnl)).toBeVisible();
      expect(sheet.getByText("$10.00")).toBeVisible();
      expect(sheet.getByText("Margin used")).toBeVisible();
      expect(
        within(screen.getByRole("dialog")).getByText("Market · Testnet"),
      ).toBeVisible();
      expect(sheet.queryByText("Est. liquidation price")).toBeNull();
      expect(sheet.queryByText(/No valuation/)).toBeNull();
      fireEvent.click(sheet.getByRole("button", { name: "Details" }));
      expect(sheet.getByText("7")).toBeVisible();
      expect(sheet.queryByText("Contract")).toBeNull();
    },
  );

  it.each(["fresh", "stale", "partial"])(
    "renders the %s wallet snapshot",
    async (state) => {
      const wallets = [
        "0xf6c02205b93d4e1fb93de4a492d4496700000000",
        "2PN82E6mv3sC8nzcSbyFWRsyNLRUvJGVWbZUU9ci6dx8",
      ];
      await replay(state, wallets);
      expect(data.wallets.map((w) => w.total_usd)).toEqual([0, 160]);
      expect(data.wallets[0].unpriced).toBe(1);
      expect(data.wallets[1].observation?.state).toBe(state);
      api = {
        wallets: wallets.map((id, i) => ({
          id,
          name: i ? "Loan" : "Trading",
          addresses: [id],
        })),
      };
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(1798296591000);
      render(<PortfolioPage />);
      expect(screen.getByText("Debt 33% of supply")).toBeVisible();
      expect(screen.queryByText(/Health factor/)).toBeNull();
      expect(screen.getByText("80 JLP")).toBeVisible();
      expect(screen.getByText("80 USDC")).toBeVisible();
      expect(screen.getByText("$240.00")).toBeVisible();
      expect(screen.getByText("$80.00")).toBeVisible();
      expect(screen.getByTestId("portfolio-total")).toHaveTextContent(
        "$160.00",
      );
      expect(opens("portfolio-positions")).toHaveLength(2);
      expect(screen.queryByText(/data for/)).toBeNull();
      click("Balance details");
      if (state !== "fresh")
        expect(
          screen.getByText(
            state === "partial"
              ? "Partial data for Loan"
              : "Stale data for Loan",
          ),
        ).toBeVisible();
      else expect(screen.queryByText(/data for/)).toBeNull();
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      fireEvent.click(opens("portfolio-positions")[1]);
      const sheet = screen.getByTestId("portfolio-position-sheet");
      expect(sheet).toHaveTextContent(
        "Excluded from net worth. Collateral is $19.96",
      );
      expect(sheet).toHaveTextContent("Trading");
      expect(sheet).toHaveTextContent("1.6642482");
      expect(sheet).toHaveTextContent("Short");
      expect(sheet).toHaveTextContent("$96.53");
    },
  );
});

describe("wallet observation coverage", () => {
  afterEach(() => {
    data = response;
    vi.useRealTimers();
  });

  it.each(["failed", "unread"] as const)(
    "keeps prices and partial value without dating %s balances or leaking reader errors",
    (coverage) => {
      const wallet = response.wallets[0]!;
      const now = wallet.chains[0]!.updated_at;
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(now * 1000);
      data = {
        wallets: [
          {
            ...wallet,
            chains: wallet.chains.map((chain) => ({
              ...chain,
              coverage,
              updated_at: 0,
              stage: "done",
              note: "RPC response: invalid type",
              packages: [
                {
                  package: "reader",
                  name: "Reader",
                  coverage: "failed",
                  note: "ABI decode error",
                },
              ],
            })),
            observation: {
              revision: "partial",
              state: "partial",
              observed_at: now,
              fresh_until: now + 60,
            },
          },
        ],
      };
      api = { wallets: FIXTURE_WALLETS.slice(0, 1) };
      render(<PortfolioPage />);
      expect(screen.queryByText(/data for/)).toBeNull();
      expect(screen.getByTestId("portfolio-total")).toHaveTextContent(
        "$31,710.58",
      );
      click("Balance details");
      fireEvent.click(screen.getByTestId("portfolio-freshness"));
      const dialog = screen.getByRole("dialog");
      expect(dialog).toHaveTextContent("Partial data for MetaMask");
      expect(dialog).toHaveTextContent("Oldest price");
      expect(dialog).not.toHaveTextContent(
        /Balances (just now|\d)|RPC response|ABI decode/,
      );
      expect(dialog).toHaveTextContent(
        coverage === "failed" ? "Balances unavailable" : "Balances not read",
      );
      expect(dialog).toHaveTextContent("Reader · Position read failed");
    },
  );

  it.each([false, true])(
    "dates only successful scans on a shared chain (balances only %s)",
    (only) => {
      const now = 1_800_000_000;
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(now * 1000);
      const first = response.wallets[0]!;
      const chain = first.chains[0]!;
      data = {
        wallets: [
          {
            ...emptyFixtureWallet(response.wallets[1]!),
            chains: [
              {
                ...chain,
                coverage: only ? "partial" : "full",
                balances_only: only,
                updated_at: now - 300,
              },
            ],
          },
          {
            ...first,
            chains: [{ ...chain, coverage: "failed", updated_at: now - 600 }],
          },
        ],
      };
      render(<PortfolioPage />);
      click("Balance details");
      const dialog = screen.getByRole("dialog");
      expect(dialog).toHaveTextContent("Balances 5 min ago");
      expect(dialog).toHaveTextContent("Ethereum failed");
    },
  );

  it("retires a confirmed zero when an unchanged snapshot ages", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_800_000_000_000);
    const wallet = emptyFixtureWallet(response.wallets[0]!);
    data = {
      wallets: [
        {
          ...wallet,
          chains: wallet.chains.map((chain) => ({
            ...chain,
            coverage: "full",
          })),
          observation: {
            revision: "empty",
            state: "confirmed_zero",
            observed_at: 1_800_000_000,
            fresh_until: 1_800_000_060,
          },
        },
      ],
    };
    api = { wallets: FIXTURE_WALLETS.slice(0, 1) };
    render(<PortfolioPage />);
    expect(screen.getByTestId("portfolio-total")).toHaveTextContent("$0.00");
    act(() => vi.advanceTimersByTime(61_000));
    expect(screen.getByText("Holdings unavailable")).toBeVisible();
    expect(screen.queryByTestId("portfolio-total")).toBeNull();
    fireEvent.click(screen.getByLabelText("Balance details"));
    expect(screen.getByText("Stale data for MetaMask")).toBeVisible();
  });

  it("names the wallets of one problem on one line in Balance details", () => {
    data = {
      wallets: response.wallets.slice(0, 2).map((wallet) => ({
        ...wallet,
        observation: {
          revision: "partial",
          state: "partial",
          observed_at: 1,
          fresh_until: null,
        },
      })),
    };
    const names = FIXTURE_WALLETS.slice(0, 2).map((wallet) => wallet.name);
    const view = render(<PortfolioPage />);
    expect(screen.queryByText(/data for/)).toBeNull();
    click("Balance details");
    expect(screen.getByText(/data for/)).toHaveTextContent(
      "Partial data for " + names.join(", "),
    );
    view.unmount();
    api = {
      wallets: FIXTURE_WALLETS.slice(0, 2).map((wallet) => ({
        ...wallet,
        name: "Rabby",
      })),
    };
    render(<PortfolioPage />);
    click("Balance details");
    expect(screen.getByText(/data for/)).toHaveTextContent(
      /^Partial data for Rabby 0x\S+, Rabby 0x\S+$/,
    );
  });
});

describe("service portfolio", () => {
  afterEach(() => {
    data = response;
  });
  it("shows a funded flat test account as tokens without creating a position or a dollar total", () => {
    data = {
      wallets: [
        {
          ...emptyFixtureWallet(response.wallets[0]!),
          services: [
            {
              location: {
                name: "Market",
                package: "example/service",
                network: "testnet",
              },
              coverage: "full",
              updated_at: 10,
              accounts: [
                {
                  id: "123",
                  label: null,
                  holdings: [
                    {
                      symbol: "USDC",
                      asset: "usdc",
                      amount: "10000",
                      available: null,
                      id: "native",
                    },
                    {
                      symbol: "LIT",
                      asset: null,
                      amount: "1000000",
                      available: "1000000",
                      id: "other",
                    },
                  ],
                  usd: null,
                  unpriced: 0,
                  equity_usd: "9985",
                  available_usd: "9736",
                },
              ],
            },
          ],
        },
      ],
    };
    render(<PortfolioPage />);
    expect(
      screen.getByText("Testnet balances are excluded from net worth."),
    ).toBeVisible();
    expect(screen.queryByTestId("portfolio-total")).toBeNull();
    expect(screen.getByText("$9,985.00")).toBeVisible();
    expect(screen.getByText("$9,736.00 available")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Open USDC · Testnet" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Open LIT · Testnet" }),
    ).toBeVisible();
    expect(screen.queryByTestId("portfolio-positions")).toBeNull();
    expect(screen.queryByText("Account equity")).toBeNull();
  });
});

describe("show all", () => {
  it("bounds a lone position logo when there is no stack ring", () => {
    render(
      <ShowMoreButton
        open={false}
        count={1}
        usd={0.02}
        marks={[
          <span className="size-full" data-testid="position-mark" key="one" />,
        ]}
        onToggle={() => {}}
      />,
    );
    expect(screen.getByTestId("position-mark").parentElement).toHaveClass(
      "size-[18px]",
      "shrink-0",
    );
  });
  it("lists two rows of token tiles and one of positions, then counts the rest", () => {
    data = withTokens(16);
    render(<PortfolioPage />);
    // 6 fixture groups + 16 more: the first six show; T1..T16 are hidden.
    expect(opens("portfolio-tokens")).toHaveLength(6);
    expect(showMore("portfolio-tokens").textContent).toBe(
      "Show 16 more·$136.00",
    );
    expect(opens("portfolio-positions")).toHaveLength(3);
    expect(showMore("portfolio-positions").textContent).toBe(
      "Show 4 more·$15,304.64",
    );
    expect(
      showMore("portfolio-tokens").querySelectorAll('[class*="size-[18px]"]'),
    ).toHaveLength(3);
    fireEvent.click(showMore("portfolio-tokens"));
    expect(opens("portfolio-tokens")).toHaveLength(22);
    expect(showMore("portfolio-tokens").textContent).toBe("Show fewer");
    expect(showMore("portfolio-tokens").getAttribute("aria-expanded")).toBe(
      "true",
    );
  });

  it.each([
    ["tokens", 44, 6],
    ["positions", 7, 3],
  ] as const)(
    "fades the scrollable edges of expanded %s and keeps Show fewer outside",
    (kind, total, initial) => {
      const id = "portfolio-" + kind;
      const name = "All " + kind;
      data = withTokens(38);
      render(<PortfolioPage />);
      const toggle = showMore(id);
      fireEvent.click(toggle);
      const grid = screen.getByRole("region", { name });
      expect(opens(id)).toHaveLength(total);
      expect(grid).not.toContainElement(toggle);
      Object.defineProperties(grid, {
        scrollHeight: { value: 1500 },
        clientHeight: { value: 480, configurable: true },
      });
      fireEvent.scroll(grid);
      expect(grid.style.maskImage).toContain(
        "black 0px, black calc(100% - 36px)",
      );
      fireEvent.scroll(grid, { target: { scrollTop: 200 } });
      expect(grid.style.maskImage).toContain(
        "black 36px, black calc(100% - 36px)",
      );
      fireEvent.scroll(grid, { target: { scrollTop: 1020 } });
      expect(grid.style.maskImage).toContain(
        "black 36px, black calc(100% - 0px)",
      );
      Object.defineProperty(grid, "clientHeight", { value: 1500 });
      fireEvent.scroll(grid, { target: { scrollTop: 0 } });
      expect(grid.style.maskImage).toBe("");
      grid.scrollTop = 100;
      fireEvent.click(toggle);
      expect(opens(id)).toHaveLength(initial);
      expect(screen.queryByRole("region", { name })).toBeNull();
      fireEvent.click(toggle);
      expect(screen.getByRole("region", { name }).scrollTop).toBe(0);
    },
  );

  it("shows each claimable LP token and keeps fees in the position value", () => {
    render(<PortfolioPage />);
    fireEvent.click(showMore("portfolio-positions"));
    const range = screen.getByRole("button", {
      name: "Open WETH / USDT #1419047",
    }).parentElement!;
    const fees = within(range).getAllByText("Claimable");
    expect(fees).toHaveLength(2);
    expect(fees[0].closest("li")).toHaveTextContent("0.0003957 WETH");
    expect(fees[1].closest("li")).toHaveTextContent("0.587 USDT");
    expect(within(range).getByText("$949.69")).toBeVisible();
  });

  it("expands the combined ledger and keeps the value ordering", () => {
    data = withTokens(16);
    render(<PortfolioPage />);
    ledger();
    expect(opens("portfolio-ledger")).toHaveLength(15);
    fireEvent.click(showMore("portfolio-ledger"));
    expect(opens("portfolio-ledger")).toHaveLength(29);
    click("Sort by value");
    expect(opens("portfolio-ledger")[0]).toHaveAccessibleName("Open T1");
  });

  it("has no Show all when everything fits", () => {
    data = response;
    render(<PortfolioPage />);
    expect(opens("portfolio-tokens")).toHaveLength(6);
    expect(
      within(section("portfolio-tokens")).queryByRole("button", {
        name: /^Show /,
      }),
    ).toBeNull();
  });
});

describe("ledger", () => {
  it("shows grouped balances, networks, wallets and day changes", () => {
    data = response;
    render(<PortfolioPage />);
    ledger();
    const list = within(screen.getByTestId("portfolio-ledger"));
    const link = list.getByRole("button", { name: "Open LINK" });
    for (const text of [
      "3.213 LINK",
      "−2.27%",
      "$28.91",
      "Ethereum",
      "MetaMask",
    ])
      expect(link).toHaveTextContent(text);
    const eth = list.getByRole("button", { name: "Open ETH" });
    expect(eth).toHaveTextContent("3 wallets");
    expect(eth).toHaveTextContent("3 chains");
    fireEvent.click(eth);
    expect(screen.getByTestId("portfolio-token-sheet")).toBeVisible();
  });
});

describe("hidden tokens", () => {
  const openLeftOut = () => click("Balance details");
  const sheet = () => screen.getByTestId("portfolio-hidden-sheet");
  const tab = (name: RegExp) => within(sheet()).getByRole("radio", { name });

  it("keeps spam counts in balance details and a quiet inventory link below", () => {
    data = response;
    render(<PortfolioPage />);
    expect(screen.queryByText(/without a trusted price/)).toBeNull();
    expect(screen.queryByText(/suspected spam/)).toBeNull();
    openLeftOut();
    const popover = screen.getByRole("dialog");
    const counts = ["Unverified", "Suspected spam"].map((title) =>
      within(popover)
        .getByText(title)
        .closest("button")!
        .textContent!.replace(title, ""),
    );
    expect(counts).toEqual(["56", "17"]);
    expect(screen.getByText("Hidden tokens")).toBeVisible();
  });

  it("opens the sheet on the kind's tab; Not priced is no link", async () => {
    data = response;
    render(<PortfolioPage />);
    openLeftOut();
    expect(
      within(screen.getByRole("dialog")).queryByRole("button", {
        name: /Not priced/,
      }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Suspected spam/ }));
    expect(tab(/^Spam/).getAttribute("aria-checked")).toBe("true");
    expect(within(sheet()).getByText(/Names show as plain text/)).toBeTruthy();
    // Spam names look like URLs: plain text, never links.
    expect(
      await within(sheet()).findByText(
        "Visit https://example.invalid to claim rewards",
      ),
    ).toBeTruthy();
    expect(sheet().querySelector("a")).toBeNull();
    fireEvent.click(tab(/^Unverified/));
    expect(tab(/^Unverified/).getAttribute("aria-checked")).toBe("true");
  });
});

/** `response` with every chain at `stage` (and `checking` on the first). */
const staged = (
  stage: "known" | "first_page" | "rest",
  checking?: number,
  empty = false,
): PortfolioResponse => ({
  wallets: response.wallets.map((read, w) => {
    const wallet = empty ? emptyFixtureWallet(read) : read;
    return {
      ...wallet,
      chains: wallet.chains.map((chain, i) => ({
        ...chain,
        ...(empty
          ? {
              coverage: "failed" as const,
              updated_at: 0,
              note: "nothing stored",
            }
          : {}),
        stage,
        checking: i === 0 && w === 0 ? checking : undefined,
      })),
    };
  }),
});

describe("a fresh read landing in stages", () => {
  beforeEach(() => {
    busy = { refreshing: false, updating: false };
  });

  it("reveals controls with the first holdings and keeps them during discovery", () => {
    data = { wallets: [] };
    api = { status: "loading", wallets: [] };
    const page = render(<PortfolioPage />);
    const expectSkeleton = () => {
      expect(screen.getByLabelText("Reading your wallets")).toBeTruthy();
      expect(screen.queryByText("No wallets yet")).toBeNull();
      expect(screen.queryByTestId("portfolio-total")).toBeNull();
      expect(screen.queryByText("All wallets")).toBeNull();
      expect(screen.queryByText("All networks")).toBeNull();
      expect(screen.queryByRole("heading", { name: /^Tokens/ })).toBeNull();
    };
    expectSkeleton();
    data = staged("known");
    page.rerender(<PortfolioPage />);
    expectSkeleton();
    api = {};
    for (const stage of ["known", "first_page", "rest"] as const) {
      busy = { refreshing: stage === "known", updating: true };
      data = staged(stage);
      page.rerender(<PortfolioPage />);
      expect(screen.queryByLabelText("Reading your wallets")).toBeNull();
      expect(screen.getByTestId("portfolio-total")).toBeTruthy();
      expect(screen.getByText("All wallets")).toBeTruthy();
      expect(screen.getByText("All networks")).toBeTruthy();
      expect(screen.getByRole("heading", { name: /^Tokens/ })).toBeTruthy();
      expect(screen.getByRole("heading", { name: /^Positions/ })).toBeTruthy();
    }
  });

  it("shows cached positions even without tokens while a refresh is pending", () => {
    busy = { refreshing: true, updating: true };
    data = {
      wallets: response.wallets.map((wallet) => ({
        ...emptyFixtureWallet(wallet),
        packages: wallet.packages,
      })),
    };
    render(<PortfolioPage />);
    expect(screen.getByRole("heading", { name: /^Positions/ })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Refresh portfolio" }),
    ).toHaveAttribute("aria-busy", "true");
  });

  it("shows the empty state once the account has confirmed no wallets", () => {
    data = { wallets: [] };
    api = { wallets: [] };
    render(<PortfolioPage />);
    expect(screen.getByText("No wallets yet")).toBeTruthy();
    expect(screen.queryByLabelText("Reading your wallets")).toBeNull();
  });

  it("shows skeletons for a new wallet until its read settles", () => {
    busy = { refreshing: true, updating: true };
    data = staged("known", undefined, true);
    render(<PortfolioPage />);
    expect(screen.getByLabelText("Reading your wallets")).toBeTruthy();
    cleanup();
    // Before the read's stages show, a first read still shows skeletons.
    data = {
      wallets: staged("known", undefined, true).wallets.map((wallet) => ({
        ...wallet,
        chains: wallet.chains.map((chain) => ({ ...chain, stage: "done" })),
      })),
    };
    render(<PortfolioPage />);
    expect(screen.getByLabelText("Reading your wallets")).toBeTruthy();
    cleanup();
    // Stages done, nothing held: the empty state, no skeleton.
    busy = { refreshing: false, updating: false };
    render(<PortfolioPage />);
    expect(screen.queryByLabelText("Reading your wallets")).toBeNull();
  });

  it("keeps the total with Updating… and counts the tokens still checked", () => {
    data = response;
    const page = render(<PortfolioPage />);
    busy = { refreshing: false, updating: true };
    data = staged("rest", 3);
    page.rerender(<PortfolioPage />);
    expect(screen.queryByTestId("portfolio-freshness")).toBeNull();
    click("Balance details");
    expect(screen.getByTestId("portfolio-freshness")).toHaveTextContent(
      "Ethereum partly read",
    );
    fireEvent.click(screen.getByTestId("portfolio-freshness"));
    expect(screen.getByText("Checking 3 more tokens…")).toBeVisible();
    expect(screen.getByText("$1,453.11")).toBeTruthy();
  });

  it("marks chains whose first stages run as still reading", () => {
    data = {
      wallets: staged("rest").wallets.map((wallet) => ({
        ...wallet,
        chains: wallet.chains.map((chain) =>
          chain.chain === "eip155:10"
            ? { ...chain, stage: "first_page" }
            : chain,
        ),
      })),
    };
    render(<PortfolioPage />);
    click("Balance details");
    expect(screen.getByTestId("portfolio-freshness")).toHaveTextContent(
      "4 of 5 chains read",
    );
    expect(screen.queryByTestId("portfolio-checking")).toBeNull();
  });
});
