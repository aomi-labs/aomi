import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { PriceHistoryResponse } from "@aomi-labs/client";
import { holdings as response } from "@/test/holdings";
import { portfolioView, positionGroups, tokenGroups } from "./model";
import { FIXTURE_WALLETS } from "@/test/portfolio";
import { PositionTile, TokenTile } from "./parts";
import { TokenSheet } from "./token-sheet";
import { formatPrice } from "@/lib/format";

const noHistory = vi.hoisted(() => async () => ({
  transactions: [],
  chains: [],
  hidden_spam: 0,
}));
vi.mock("./portfolio-context", () => ({
  usePortfolio: () => ({ transactions: noHistory, updating: false }),
}));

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

const april = 1_775_000_000;
function open(props: Partial<ComponentProps<typeof TokenSheet>> = {}) {
  const onAsk = vi.fn();
  const load = vi.fn(async () => history);
  render(
    <TokenSheet
      group={eth}
      total={112_144.91}
      balancesAt={april}
      history={load}
      wallets={FIXTURE_WALLETS}
      onSeeAll={vi.fn()}
      onAsk={onAsk}
      onClose={vi.fn()}
      {...props}
    />,
  );
  return {
    onAsk,
    load,
    sheet: within(screen.getByTestId("portfolio-token-sheet")),
  };
}
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const region = (name: string) => within(screen.getByRole("region", { name }));
const line = (label: string) => screen.getByText(label).parentElement!;

describe("token sheet", () => {
  it("shows the balance, the day in dollars, and the wallets at once, the facts behind Details", async () => {
    const { sheet } = open();
    expect(await sheet.findByTestId("token-chart")).toBeVisible();
    expect(sheet.queryByRole("group", { name: "Token" })).toBeNull();
    expect(sheet.getByText("$1,899.11")).toBeVisible();
    expect(sheet.getByText("1.314 ETH")).toBeVisible();
    expect(sheet.getByText("−$19.57")).toBeVisible();
    expect(sheet.getByText("(−1.02%)")).toBeVisible();
    const held = region("Where you hold it");
    expect(held.getAllByRole("button")).toHaveLength(3);
    expect(held.getByText("1.2 ETH")).toBeVisible();
    expect(held.getAllByRole("img", { name: "Base" })[0]).toBeVisible();
    expect(held.getByText("91.3%")).toBeVisible();
    expect(sheet.queryByText("Share of portfolio")).toBeNull();
    click("Details");
    expect(line("Share of portfolio")).toHaveTextContent("1.7%");
    expect(line("Price source")).toHaveTextContent("DefiLlama");
    expect(screen.getAllByText("Updated")).toHaveLength(1);
    for (const gone of [/wallets$/, /chains$/, /not listed/, /^Contract/])
      expect(sheet.queryByText(gone)).toBeNull();
  });

  it("leaves out the share of an unknown total and the day without a change", () => {
    open({
      total: null,
      group: { ...eth, price: { ...eth.price!, change_24h: null } },
    });
    click("Details");
    expect(screen.queryByText("Share of portfolio")).toBeNull();
    expect(screen.queryByText("Last 24h")).toBeNull();
  });

  it("keeps the 30 day figures while the chart shows another span", async () => {
    const load = vi.fn(async (_: string, span: PriceHistoryResponse["span"]) =>
      span === "30d"
        ? history
        : {
            ...history,
            span,
            points: history.points.map(([at, usd]): [number, number] => [
              at,
              usd * 10,
            ]),
          },
    );
    open({ history: load });
    const figures = () => {
      expect(line("30d low")).toHaveTextContent("$1,388.06");
      expect(line("30d high")).toHaveTextContent("$2,039.55");
      expect(line("Below 30d high")).toHaveTextContent("29%");
    };
    await screen.findByTestId("token-chart");
    figures();
    fireEvent.click(screen.getByRole("radio", { name: "1y" }));
    await screen.findByRole("slider", { name: "ETH price, 1 year" });
    expect(screen.getByText("in 1 year")).toBeVisible();
    figures();
  });

  it("asks about the whole group from the footer", () => {
    const { onAsk, sheet } = open();
    const actions = screen.getByTestId("portfolio-sheet-actions");
    expect(sheet.queryByRole("button", { name: "Swap" })).toBeNull();
    for (const name of ["Swap", "Send", "Bridge", "Ask Aomi"])
      fireEvent.click(within(actions).getByRole("button", { name }));
    expect(onAsk.mock.calls).toEqual([
      [eth, "Swap", undefined],
      [eth, "Send", undefined],
      [eth, "Bridge", undefined],
      [eth, undefined, undefined],
    ]);
  });

  it("scopes actions to a picked wallet, keeps the chart and goes back with focus", async () => {
    const safe = FIXTURE_WALLETS[1]!;
    const extra = eth.rows.find((row) => row.token.chain === "eip155:42161")!;
    const group = tokenGroups([
      ...eth.rows,
      { ...extra, wallet: safe, address: safe.addresses[0]! },
    ])[0]!;
    const { onAsk } = open({ group });
    await screen.findByTestId("token-chart");
    const wallets = region("Where you hold it");
    expect(wallets.getByText("1.296 ETH")).toBeVisible();
    expect(wallets.getByRole("img", { name: "Base, Arbitrum" })).toBeVisible();
    expect(wallets.queryByText(/Arbitrum/)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "7d" }));
    click(/^Safe/);
    // The list stays; the wallet's networks take the place of the chart.
    const picked = wallets.getByRole("button", { name: /^Safe/ });
    expect(picked).toHaveAttribute("aria-pressed", "true");
    expect(wallets.getAllByRole("button")).toHaveLength(3);
    const held = region("Networks");
    expect(held.getByText("Base")).toBeVisible();
    expect(held.getByText("Arbitrum")).toBeVisible();
    expect(held.queryByRole("button")).toBeNull();
    click("Send");
    expect(onAsk).toHaveBeenCalledWith(
      expect.objectContaining({
        rows: group.rows.filter((row) => row.wallet.id === safe.id),
      }),
      "Send",
      safe.id,
    );
    click("Back to holdings");
    expect(picked).toHaveFocus();
    expect(screen.queryByRole("region", { name: "Networks" })).toBeNull();
    expect(screen.getByRole("radio", { name: "7d" })).toBeChecked();
    // A second click on the wallet leads back as well.
    fireEvent.click(picked);
    fireEvent.click(picked);
    expect(screen.getByText("Balance")).toBeVisible();
    click("Ask Aomi");
    expect(onAsk).toHaveBeenLastCalledWith(group, undefined, undefined);
  });

  it("excludes watched addresses from group actions", () => {
    const safe = FIXTURE_WALLETS[1]!;
    const mixed = portfolioView(response, [safe], {
      wallet: "all",
      chain: "all",
    }).tokens.find((group) => group.symbol === "ETH")!;
    const { onAsk } = open({ group: mixed });
    click("Send");
    expect(
      onAsk.mock.calls[0]![0].rows.map(
        (row: { address: string }) => row.address,
      ),
    ).toEqual(safe.addresses);
  });

  it("offers no transaction for a token held only by watched addresses", () => {
    open({
      group: portfolioView(response, [], { wallet: "all", chain: "all" })
        .tokens[0]!,
    });
    expect(screen.getByRole("button", { name: "Ask Aomi" })).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /Swap|Send|Bridge/ }),
    ).toBeNull();
  });

  it("shows a single wallet with its network and contract, and no share", () => {
    const morpho = view.tokens.find((group) => group.symbol === "MORPHO")!;
    open({ group: morpho });
    const held = region("Where you hold it");
    expect(held.getByText("MetaMask")).toBeVisible();
    expect(held.getByText("Ethereum")).toBeVisible();
    expect(held.getByText("· 1,473 MORPHO")).toBeVisible();
    expect(held.queryByText(/%$/)).toBeNull();
    expect(held.queryByRole("button")).toBeNull();
    click("Details");
    expect(line("Contract")).toHaveTextContent("0x58D9…c2B2");
    expect(
      screen.getByRole("button", { name: "Copy token address" }),
    ).toBeVisible();
  });

  it("opens several contracts, each once with its network", () => {
    const usdc = view.tokens.find((group) => group.symbol === "USDC")!;
    open({ group: tokenGroups([...usdc.rows, usdc.rows[0]!])[0]! });
    click("Details");
    expect(screen.queryByText("Contract")).toBeNull();
    click("Contracts");
    expect(
      screen.getAllByRole("button", { name: "Copy token address" }),
    ).toHaveLength(2);
    const facts = within(screen.getByRole("dialog", { name: "Details" }));
    expect(facts.getByText("Ethereum")).toBeVisible();
    expect(facts.getByText("Base")).toBeVisible();
  });

  it("follows the pointer on the chart and returns to now on leaving", async () => {
    open();
    const chart = await screen.findByTestId("token-chart");
    chart.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 300, height: 88 }) as DOMRect;
    const price = screen.getByTestId("token-chart-value");
    const now = formatPrice(eth.price!.usd);
    expect(price.textContent).toBe(now);
    // Three points: x = 150 of 300 is the middle one, the low.
    fireEvent.pointerMove(chart, { clientX: 150 });
    expect(price.textContent).toBe("$1,388.06");
    expect(screen.getByText("−31.94%")).toBeTruthy();
    // Every move lands at once: nothing on the chart eases toward a point.
    expect(chart.innerHTML).not.toContain("transition");
    fireEvent.pointerLeave(chart);
    expect(price.textContent).toBe(now);
    expect(screen.getByText("in 30 days")).toBeTruthy();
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
    open({ history: load });
    expect(await screen.findByText("No history for 30 days")).toBeVisible();
    expect(screen.queryByText("30d low")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "7d" }));
    expect(await screen.findByTestId("token-chart")).toBeVisible();
    expect(screen.queryByText(/No history/)).toBeNull();
  });
});
