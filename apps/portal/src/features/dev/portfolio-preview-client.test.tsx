import { positionPanels } from "./position-panels";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { PortfolioPreviewClient } from "@/features/dev/portfolio-preview-client";
import {
  PREVIEW_PORTFOLIO_RESPONSE,
  PREVIEW_WALLETS,
} from "@/features/dev/portfolio-preview-fixture";

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});

describe("PortfolioPreviewClient", () => {
  it("renders the reconciled example with dark theme and zero network requests", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(<PortfolioPreviewClient />);

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(screen.getByTestId("portfolio-page")).toBeVisible();
    expect(screen.getByText("Known net worth")).toBeVisible();
    expect(screen.getByTestId("portfolio-total")).toHaveTextContent(
      "$2,655.61",
    );

    const header = screen.getByTestId("portfolio-total").closest("header")!;
    expect(within(header).getByText("deposited")).toBeVisible();
    expect(within(header).getByText("$238.71")).toBeVisible();

    expect(screen.getByRole("button", { name: "Tokens 13" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Positions 4" })).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Positions 4" }));
    const positions = screen.getByTestId("portfolio-positions");
    fireEvent.click(
      within(positions).getByRole("button", { name: /Show 1 more/ }),
    );
    expect(within(positions).getByText("Aave V3")).toBeVisible();
    expect(within(positions).getByText("$10.73")).toBeVisible();
    expect(within(positions).getByText("Fluid")).toBeVisible();
    expect(within(positions).getByText("Arbitrum")).toBeVisible();
    expect(within(positions).getByText("$5.01")).toBeVisible();

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("exposes 8 wallet groups including dual EVM/Solana, 2 agents, and 3 watch-only", () => {
    expect(PREVIEW_WALLETS).toHaveLength(8);
    expect(PREVIEW_WALLETS.filter((w) => w.agent)).toHaveLength(2);
    expect(
      PREVIEW_WALLETS.filter((w) => w.id.startsWith("watch:")),
    ).toHaveLength(3);
    expect(
      PREVIEW_WALLETS.some(
        (w) =>
          w.addresses.some((a) => a.startsWith("0x")) &&
          w.addresses.some((a) => !a.startsWith("0x")),
      ),
    ).toBe(true);

    const totalFromWallets = PREVIEW_PORTFOLIO_RESPONSE.wallets.reduce(
      (sum, w) => sum + w.total_usd,
      0,
    );
    expect(Math.round(totalFromWallets * 100) / 100).toBe(2655.61);

    render(<PortfolioPreviewClient />);
    fireEvent.click(screen.getByRole("button", { name: "Choose wallet" }));
    const menu = screen.getByRole("dialog", { name: "Choose wallet" });
    expect(within(menu).getByText("8 wallets")).toBeVisible();
    expect(within(menu).getAllByText(/Agent wallet/)).toHaveLength(2);
    expect(within(menu).getAllByText(/Watch only/)).toHaveLength(3);
    expect(within(menu).getByText("MetaMask")).toBeVisible();
    expect(within(menu).getByText("Rabby")).toBeVisible();
    expect(within(menu).getByText("Phantom")).toBeVisible();

    fireEvent.click(within(menu).getByRole("button", { name: /Hoodit/ }));
    expect(screen.getByTestId("portfolio-total")).toHaveTextContent("$185.13");
  });

  it("persists a watch-only alias without changing its balance", () => {
    const first = render(<PortfolioPreviewClient />);
    const click = (name: string | RegExp) =>
      fireEvent.click(screen.getByRole("button", { name }));
    click("Choose wallet");
    click("Rename Banana");
    fireEvent.change(screen.getByLabelText("Wallet name"), {
      target: { value: "Savings" },
    });
    click("Save");
    first.unmount();
    render(<PortfolioPreviewClient />);
    click("Choose wallet");
    click(/^Savings/);
    expect(screen.getByTestId("portfolio-total")).toHaveTextContent("$97.69");
  });

  it("subtracts Jupiter debt once and shows cash and Token-2022 assets", () => {
    render(<PortfolioPreviewClient />);
    const click = (name: string | RegExp) =>
      fireEvent.click(screen.getByRole("button", { name }));
    for (const [name, amount] of [
      [/Hyperliquid/, "$29.86"],
      [/Robinhood/, "$50.01"],
    ] as const) {
      click("Filter by chain");
      click(name);
      expect(screen.getByTestId("portfolio-total")).toHaveTextContent(amount);
    }
    click("Filter by chain");
    click(/All chains/);
    click("Choose wallet");
    click(/^Sol Dottie/);
    expect(screen.getByTestId("portfolio-total")).toHaveTextContent("$151.92");
    expect(screen.getByText("Jupiter Lend")).toBeVisible();
    expect(screen.getByText("borrowed")).toBeVisible();
    click("Choose wallet");
    click(/^Apple/);
    expect(screen.getByTestId("portfolio-total")).toHaveTextContent("$17.01");
    expect(screen.getByText("PAXG")).toBeVisible();
  });

  it("supports interactive chain filtering", () => {
    render(<PortfolioPreviewClient />);
    fireEvent.click(screen.getByRole("button", { name: "Filter by chain" }));
    fireEvent.click(screen.getByRole("button", { name: /Arbitrum/ }));
    expect(screen.getByTestId("portfolio-total")).toHaveTextContent("$194.41");
    expect(screen.getByRole("button", { name: "Positions 1" })).toBeVisible();
    expect(
      within(screen.getByTestId("portfolio-positions")).getByText("Fluid"),
    ).toBeVisible();
  });
});

function openPanel(name: string, tab: string) {
  render(<PortfolioPreviewClient />);
  fireEvent.click(screen.getByRole("button", { name: "Positions 4" }));
  fireEvent.click(screen.getByRole("button", { name: "Open " + name }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByText(tab));
  return dialog;
}

it("shows risk scenarios without changing the Jupiter account", () => {
  const d = openPanel("Jupiter Lend", "Health");
  expect(d.getByText("64.1%")).toBeVisible();
  const select = d.getByLabelText("Fixture state");
  fireEvent.change(select, { target: { value: "near" } });
  expect(d.getByText("Near threshold")).toBeVisible();
  fireEvent.change(select, { target: { value: "default" } });
  fireEvent.click(d.getByText("Scenarios"));
  fireEvent.change(d.getByLabelText("JLP price shock"), {
    target: { value: "-80" },
  });
  expect(d.getByText("At or above limit")).toBeVisible();
  fireEvent.change(d.getByLabelText("Repay debt"), {
    target: { value: "100" },
  });
  expect(d.getAllByText("No debt")).toHaveLength(2);
  fireEvent.click(d.getByText("Reset scenario"));
  expect(d.getByText("Below limit")).toBeVisible();
  fireEvent.change(d.getByLabelText("Fixture state"), {
    target: { value: "stale" },
  });
  expect(d.getByText(/last observation/)).toBeVisible();
  fireEvent.click(d.getByText("Holdings"));
  expect(d.getByText("JLP")).toBeVisible();
});

it("reprices Orca fees and preserves the simulation across tabs", () => {
  const d = openPanel("Orca Whirlpool", "Range");
  expect(d.getByText("In range")).toBeVisible();
  fireEvent.change(d.getByRole("slider"), { target: { value: "72" } });
  expect(d.getByText("Above range")).toBeVisible();
  fireEvent.click(d.getByText("Fees"));
  expect(d.getByText("$13.44")).toBeVisible();
  expect(d.getByText("$14.10")).toBeVisible();
  fireEvent.change(d.getByLabelText("Fixture state"), {
    target: { value: "unavailable" },
  });
  expect(d.getByText(/Analytics unavailable/)).toBeVisible();
});

it("renders a third package without a venue-specific component", () => {
  expect(positionPanels("unknown")).toBeUndefined();
  render(<>{positionPanels("preview:pendle:maturity")?.get("Maturity")}</>);
  expect(screen.getByText("16.89%")).toBeVisible();
  expect(screen.getByText("90")).toBeVisible();
});
