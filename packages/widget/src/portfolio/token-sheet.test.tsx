import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { PriceHistoryResponse } from "@aomi-labs/client";
import { holdings as response } from "@/test/holdings";
import { portfolioView, positionGroups, tokenGroups } from "./model";
import { FIXTURE_WALLETS } from "@/test/portfolio";
import { CappedList } from "./capped-list";
import { PositionTile, TokenTile } from "./parts";
import { TokenSheet } from "./token-sheet";
import ServiceDetail from "./service-detail";
import { accountReference } from "./service-reference";
import { formatPrice } from "@/lib/format";

// jsdom has no PointerEvent; a MouseEvent carries clientX and pointerType.
if (typeof window.PointerEvent === "undefined")
  window.PointerEvent = class extends MouseEvent {
    pointerType: string;
    pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerType = init.pointerType ?? "mouse";
      this.pointerId = init.pointerId ?? 1;
    }
  } as unknown as typeof PointerEvent;

const view = portfolioView(response, FIXTURE_WALLETS, {
  wallet: "all",
  chain: "all",
});
const eth = view.tokens.find((group) => group.group === "eth")!;
const names = new Map<string, string>();

const history: PriceHistoryResponse = {
  asset: "eip155:8453/native",
  span: "30d",
  points: [
    [1_762_905_600, 2039.55],
    [1_764_000_000, 1388.06],
    [1_765_411_200, 1444.82],
  ],
  source: "defillama",
  fetched_at: 1_765_411_260,
};

describe("service holdings", () => {
  const location = {
    package: "example/service",
    name: "Service",
    network: "mainnet",
  };
  const row = eth.rows[0]!;
  const account = {
    id: "7",
    label: null,
    unpriced: 0,
    holdings: [],
    equity_usd: "2000",
    available_usd: "1500",
    usd: 2000,
  };
  const held = {
    location,
    account,
    wallet: row.wallet,
    address: row.address,
    available: "0.5",
    token: {
      symbol: "ETH",
      group: "eth",
      icon: "token:eth",
      name: null,
      amount: 1,
      usd: null,
    },
  };
  it("opens current funds and shows each position’s margin inside its account", async () => {
    const base = view.positions[0]!.position;
    const position = {
      ...base,
      key: "service:example:service:mainnet/7/position",
      account: account.id,
      location,
      name: "ETH long",
      kind: "perp",
      legs: [{ ...base.legs[0]!, role: "long", amount: 2, symbol: "ETH" }],
      perp: {
        size_usd: 4000,
        collateral_usd: 200,
        mark_usd: 2000,
        entry_usd: 2000,
        liquidation_usd: null,
      },
    };
    render(
      <ServiceDetail
        target={accountReference(held)}
        accounts={[{ ...held, coverage: "full" }]}
        portfolio={{
          ask: vi.fn(),
          history: vi.fn(),
          packageNames: names,
          positions: [{ ...row, position }],
          tokens: tokenGroups([], [held]),
          status: "ready",
          updating: false,
        }}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText("$1,500.00")).toBeVisible();
    expect(screen.getByRole("button", { name: /ETH long/ })).toHaveTextContent(
      "$200.00 margin",
    );
    fireEvent.click(screen.getByRole("button", { name: /^ETH 1$/ }));
    expect(await screen.findByText("Held on")).toBeVisible();
  });
  it("links a historical position to its account without substituting a spot balance", () => {
    const inspectService = vi.fn();
    render(
      <ServiceDetail
        target={{
          ...accountReference(held),
          kind: "asset",
          usage: "position",
          asset: "eth",
          symbol: "ETH",
          icon: "token:eth",
          position: "old-position",
        }}
        accounts={[{ ...held, coverage: "full" }]}
        portfolio={{
          ask: vi.fn(),
          history: vi.fn(),
          inspectService,
          packageNames: names,
          positions: [],
          tokens: tokenGroups([], [held]),
          status: "ready",
          updating: false,
        }}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText("ETH")).toBeVisible();
    expect(screen.getByText(/This position isn’t/)).toBeVisible();
    expect(screen.queryByText("Held on")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View account" }));
    expect(inspectService).toHaveBeenCalledWith(accountReference(held));
  });

  it("keeps testnet balances identifiable across services and preserves the quantity", () => {
    const group = tokenGroups(
      [],
      ["first", "second"].map((name) => ({
        ...held,
        location: { package: "example/" + name, name, network: "testnet" },
        token: { ...held.token, group: "testnet:eth", amount: 1.6619 },
      })),
    )[0]!;
    render(<TokenTile group={group} manyWallets={false} onOpen={vi.fn()} />);
    const tile = screen.getByRole("button", { name: "Open ETH · Testnet" });
    expect(tile).toHaveTextContent("2 places · Testnet");
    expect(tile).toHaveTextContent("3.3238 ETH");
  });

  it("service funds have no chain, contract, transfer actions or price history", () => {
    const onAccount = vi.fn();
    const group = tokenGroups([], [held])[0]!;
    render(
      <TokenSheet
        group={group}
        onAccount={onAccount}
        balancesAt={1}
        history={vi.fn()}
        onAsk={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText("Held on")).toBeVisible();
    expect(screen.getByText("Service · Mainnet")).toBeVisible();
    expect(screen.getByText("0.5 available")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Service · Mainnet/ }));
    expect(onAccount).toHaveBeenCalledWith(held);
    for (const name of ["Send", "Swap", "Bridge", "Price", "Contracts"])
      expect(screen.queryByText(name)).toBeNull();
  });
  it("combines verified live holdings but hands only deployments to Send", () => {
    const group = tokenGroups([row], [held])[0]!;
    const ask = vi.fn();
    render(
      <TokenSheet
        group={group}
        balancesAt={1}
        history={vi.fn()}
        onAsk={ask}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText("Service · Mainnet")).toBeVisible();
    expect(group.amount).toBe((row.token.amount ?? 0) + 1);
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(ask.mock.calls[0]?.[0]).toMatchObject({
      amount: row.token.amount,
      rows: [row],
      serviceRows: [],
    });
  });
});

describe("token tile", () => {
  it("shows the total, the 24h change, its chains and its wallets", () => {
    const onOpen = vi.fn();
    render(<TokenTile group={eth} manyWallets onOpen={onOpen} />);
    const tile = screen.getByRole("button", { name: "Open ETH" });
    expect(within(tile).getByText("$1,899.11")).toBeTruthy();
    expect(within(tile).getByText("−1.02%")).toBeTruthy();
    expect(within(tile).getByText("3 chains")).toBeTruthy();
    expect(within(tile).getByText("3 wallets")).toBeTruthy();
    fireEvent.click(tile);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("names a single chain and leaves wallets out with one in view", () => {
    const weth = view.tokens.find((group) => group.group === "weth")!;
    render(<TokenTile group={weth} manyWallets={false} onOpen={vi.fn()} />);
    expect(screen.getByText("Ethereum")).toBeTruthy();
    expect(screen.queryByText("MetaMask")).toBeNull();
  });
});

describe("the wallet shows once", () => {
  it("names a wallet on a card without its address", () => {
    const aave = view.positions.find(
      (row) => row.position.package === "aomi/aave",
    )!;
    render(
      <PositionTile
        group={positionGroups([aave])[0]!}
        names={names}
        onOpen={vi.fn()}
        onAsk={vi.fn()}
      />,
    );
    expect(screen.getByText("MetaMask")).toBeTruthy();
    expect(screen.queryByText("0x1111…1111")).toBeNull();
  });

  it("shows a watched address once, with the plain wallet glyph", () => {
    const watched = portfolioView(
      response,
      FIXTURE_WALLETS.filter((wallet) => wallet.id !== "fixture:safe"),
      { wallet: "all", chain: "all" },
    ).positions.find((row) => row.position.kind === "vault")!;
    render(
      <PositionTile
        group={positionGroups([watched])[0]!}
        names={names}
        onOpen={vi.fn()}
        onAsk={vi.fn()}
      />,
    );
    expect(screen.getAllByText("0x2222…2222")).toHaveLength(1);
  });
});

describe("capped list", () => {
  const rows = (n: number) =>
    Array.from({ length: n }, (_, i) => <div key={i}>Row {i + 1}</div>);

  it("caps past three rows with an always-present more line", () => {
    render(
      <CappedList label="Chains holding ETH" noun="chains">
        {rows(5)}
      </CappedList>,
    );
    expect(
      screen.getByRole("region", {
        name: "Chains holding ETH: 5, 3 shown at a time",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /\+2 more chains/ }),
    ).toBeTruthy();
  });

  it("is a plain list at three rows or fewer", () => {
    render(
      <CappedList label="Wallets" noun="wallets">
        {rows(3)}
      </CappedList>,
    );
    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

/** A window wide enough for two columns. */
function widen() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(min-width: 768px)",
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}
afterEach(() => vi.unstubAllGlobals());

describe("token sheet", () => {
  it("shows price, holdings and details together on a wide screen, once each", async () => {
    widen();
    const load = vi.fn(async () => history);
    render(
      <TokenSheet
        group={eth}
        balancesAt={view.updatedAt}
        history={load}
        onAsk={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const sheet = within(screen.getByTestId("portfolio-token-sheet"));
    expect(await sheet.findByTestId("token-chart")).toHaveClass("h-[220px]");
    expect(sheet.queryByRole("group", { name: "Token" })).toBeNull();
    expect(sheet.getAllByRole("region", { name: "Holdings" })).toHaveLength(1);
    expect(sheet.getByText("24h change").parentElement).toHaveTextContent(
      "−1.02%",
    );
    expect(sheet.getByText("Price source")).toBeVisible();
    expect(sheet.getByText("0x1111…1111")).toBeVisible();
    // A wallet and back again keeps the chart that was there.
    fireEvent.click(sheet.getByRole("radio", { name: "7d" }));
    fireEvent.click(sheet.getByRole("button", { name: /^Safe/ }));
    expect(sheet.getByRole("radio", { name: "7d" })).toBeChecked();
    fireEvent.click(sheet.getByRole("button", { name: "Back to holdings" }));
    expect(sheet.getByRole("button", { name: /^Safe/ })).toHaveFocus();
    expect(load.mock.calls).toEqual([
      ["eip155:8453/native", "30d"],
      ["eip155:8453/native", "7d"],
    ]);
  });

  it("shows where it is held and who holds it; each button asks", async () => {
    const onAsk = vi.fn();
    const load = vi.fn(async () => history);
    render(
      <TokenSheet
        group={eth}
        balancesAt={view.updatedAt}
        history={load}
        onAsk={onAsk}
        onClose={vi.fn()}
      />,
    );
    const sheet = screen.getByTestId("portfolio-token-sheet");
    expect(screen.getByText("Ether")).toBeTruthy();
    expect(load).not.toHaveBeenCalled();
    const holdings = within(sheet).getByRole("region", { name: "Holdings" });
    expect(within(sheet).getByText("$1,899.11")).toBeVisible();
    expect(within(holdings).getByText("3 wallets")).toBeVisible();
    expect(within(holdings).getByText("By wallet")).toBeVisible();
    expect(within(holdings).getByText("91.3%")).toBeVisible();
    expect(within(holdings).queryByText("Base")).toBeNull();
    expect(within(holdings).getByText("0x2222…2222")).toBeVisible();
    expect(
      within(sheet).getByText(/1 holding under \$0\.01 not listed/),
    ).toBeVisible();
    fireEvent.click(within(sheet).getByRole("button", { name: "Details" }));
    expect(within(sheet).getByText("3 chains")).toBeVisible();
    fireEvent.click(within(sheet).getByRole("button", { name: "Price" }));
    expect(screen.getByTestId("token-price").textContent).toBe(
      formatPrice(eth.price!.usd),
    );
    expect(load).toHaveBeenCalledWith("eip155:8453/native", "30d");
    await waitFor(() =>
      expect(
        within(sheet).getByText(/High \$2,039\.55 · Low \$1,388\.06/),
      ).toBeTruthy(),
    );
    // The buttons sit in a footer outside the scrolling body.
    const actions = screen.getByTestId("portfolio-sheet-actions");
    expect(sheet.contains(actions)).toBe(false);
    for (const name of ["Swap", "Send", "Bridge", "Ask Aomi"])
      fireEvent.click(within(actions).getByRole("button", { name }));
    expect(onAsk.mock.calls).toEqual([
      [eth, "Swap", undefined],
      [eth, "Send", undefined],
      [eth, "Bridge", undefined],
      [eth, undefined, undefined],
    ]);
  });

  it("scopes a token action to the picked wallet and chain and excludes watches from group actions", async () => {
    const safe = FIXTURE_WALLETS[1]!;
    const mixed = portfolioView(response, [safe], {
      wallet: "all",
      chain: "all",
    }).tokens.find((group) => group.symbol === "ETH")!;
    const ask = vi.fn();
    render(
      <TokenSheet
        group={mixed}
        balancesAt={null}
        history={vi.fn()}
        onAsk={ask}
        onClose={vi.fn()}
      />,
    );
    const click = (name: string | RegExp) =>
      fireEvent.click(screen.getByRole("button", { name }));
    click("Send");
    const [target] = ask.mock.calls[0]!;
    expect(target.rows.map((row: { address: string }) => row.address)).toEqual(
      mixed.rows
        .filter((row) => row.wallet.id === safe.id)
        .map((row) => row.address),
    );
    click(/^Safe/);
    await waitFor(() => expect(screen.getByText("Held on")).toBeVisible());
    expect(screen.getByText("Base")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Base/ })).toBeNull();
    expect(screen.queryByText("Native token")).toBeNull();
    click("Swap");
    expect(ask).toHaveBeenLastCalledWith(
      expect.objectContaining({
        rows: [
          expect.objectContaining({
            address: safe.addresses[0],
            token: expect.objectContaining({ chain: "eip155:8453" }),
          }),
        ],
      }),
      "Swap",
      safe.id,
    );
    click("Back to holdings");
    expect(screen.getByRole("button", { name: /^Safe/ })).toHaveFocus();
    click("Ask Aomi");
    expect(ask).toHaveBeenLastCalledWith(mixed, undefined, undefined);
  });

  it("keeps all chains for the selected wallet and can go back from Details", async () => {
    const safe = FIXTURE_WALLETS[1]!;
    const extra = eth.rows.find((row) => row.token.chain === "eip155:42161")!;
    const group = tokenGroups([
      ...eth.rows,
      { ...extra, wallet: safe, address: safe.addresses[0]! },
    ])[0]!;
    const ask = vi.fn();
    render(
      <TokenSheet
        group={group}
        balancesAt={null}
        history={vi.fn()}
        onAsk={ask}
        onClose={vi.fn()}
      />,
    );
    const click = (name: string | RegExp) =>
      fireEvent.click(screen.getByRole("button", { name }));
    click(/^Safe/);
    await waitFor(() => expect(screen.getByText("Base")).toBeVisible());
    expect(screen.getByText("Arbitrum")).toBeVisible();
    click("Send");
    expect(ask).toHaveBeenCalledWith(
      expect.objectContaining({
        rows: group.rows.filter((row) => row.wallet.id === safe.id),
      }),
      "Send",
      safe.id,
    );
    click("Details");
    expect(screen.queryByText("Contracts")).toBeNull();
    click("Back to holdings");
    expect(screen.getByRole("button", { name: /^Safe/ })).toHaveFocus();
  });

  it("lists each contract once in Details and keeps the chain rows static", () => {
    const usdc = view.tokens.find((group) => group.symbol === "USDC")!;
    const base = usdc.rows.find((row) => row.token.chain === "eip155:8453")!;
    const other = usdc.rows.find((row) => row.wallet.id !== base.wallet.id)!;
    const group = tokenGroups([
      ...usdc.rows,
      { ...other, token: base.token },
    ])[0]!;
    render(
      <TokenSheet
        group={group}
        balancesAt={null}
        history={vi.fn()}
        onAsk={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(
      screen.getAllByRole("button", { name: "Copy token address" }),
    ).toHaveLength(2);
    expect(screen.getByTitle(base.token.address)).toBeVisible();
    expect(screen.getByText("Ethereum")).toBeVisible();
    expect(screen.getByText("Base")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Holdings" }));
    fireEvent.click(screen.getByRole("button", { name: /^Safe/ }));
    const holdings = within(screen.getByRole("region", { name: "Holdings" }));
    expect(holdings.getByText("Base").closest("button")).toBeNull();
    expect(holdings.getByText("100%")).toBeInTheDocument();
    expect(holdings.queryByTitle(base.token.address)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(
      screen.getByRole("button", { name: "Copy token address" }),
    ).toHaveAttribute("title", base.token.address);
    expect(screen.queryByText("Ethereum")).toBeNull();
  });

  it("shows tracked holdings without transaction actions", async () => {
    const watched = portfolioView(response, [], { wallet: "all", chain: "all" })
      .tokens[0]!;
    render(
      <TokenSheet
        group={watched}
        balancesAt={null}
        history={vi.fn(async () => history)}
        onAsk={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole("region", { name: "Holdings" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Ask Aomi" })).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /Swap|Send|Bridge/ }),
    ).toBeNull();
  });

  it("shows a single wallet once above the chain breakdown", async () => {
    const safeOnly = portfolioView(response, FIXTURE_WALLETS, {
      wallet: "fixture:safe",
      chain: "all",
    }).tokens.find((group) => group.wallets.length === 1)!;
    render(
      <TokenSheet
        group={safeOnly}
        balancesAt={null}
        history={vi.fn(async () => history)}
        onAsk={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const holdings = screen.getByRole("region", { name: "Holdings" });
    expect(within(holdings).getByText("Held on")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Back to holdings" }),
    ).toBeNull();
    expect(within(holdings).getAllByText("Safe")).toHaveLength(1);
  });

  it("follows the pointer on the chart and returns to now on leaving", async () => {
    render(
      <TokenSheet
        group={eth}
        balancesAt={null}
        history={vi.fn(async () => history)}
        onAsk={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Price" }));
    const chart = await screen.findByTestId("token-chart");
    chart.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 300, height: 88 }) as DOMRect;
    const price = screen.getByTestId("token-price");
    const now = price.textContent;
    // Three points: x = 150 of 300 is the middle one, the low.
    fireEvent.pointerMove(chart, { clientX: 150 });
    expect(price.textContent).toBe("$1,388.06");
    // The pill beside the price holds the change since the span began.
    expect(screen.getByText("−31.94%")).toBeTruthy();
    // Every move lands at once: nothing on the chart eases toward a point.
    expect(chart.innerHTML).not.toContain("transition");
    fireEvent.pointerMove(chart, { clientX: 0 });
    expect(price.textContent).toBe("$2,039.55");
    fireEvent.pointerLeave(chart);
    expect(price.textContent).toBe(now);
    expect(screen.getByText("24h")).toBeTruthy();
    expect(chart.className).toContain("cursor-default");
    expect(chart).toHaveAttribute("role", "slider");
    fireEvent.keyDown(chart, { key: "Home" });
    expect(price.textContent).toBe("$2,039.55");
    fireEvent.keyDown(chart, { key: "ArrowRight" });
    expect(chart).toHaveAttribute("aria-valuenow", "1");
    expect(chart.getAttribute("aria-valuetext")).toContain("$1,388.06");
    fireEvent.blur(chart);
    expect(price.textContent).toBe(now);
  });

  it("keeps other spans available when price history is missing", async () => {
    const load = vi.fn(
      async (_asset: string, span: PriceHistoryResponse["span"]) => {
        if (span === "7d") return { ...history, span };
        throw new Error("HTTP 404: Not Found");
      },
    );
    render(
      <TokenSheet
        group={eth}
        balancesAt={null}
        history={load}
        onAsk={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Price" }));
    expect(
      await screen.findByText(/No price history for 30 days/),
    ).toBeVisible();
    expect(
      screen.getByRole("radiogroup", { name: "Price chart span" }),
    ).toBeVisible();
    expect(screen.queryByText(/High/)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "7d" }));
    expect(await screen.findByTestId("token-chart")).toBeVisible();
    expect(screen.queryByText(/No price history/)).toBeNull();
  });
});
