import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { PortfolioPreviewClient } from "@/features/dev/portfolio-preview-client";
import {
  PREVIEW_PORTFOLIO_RESPONSE,
  PREVIEW_WALLETS,
} from "@/features/dev/portfolio-preview-fixture";

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove("dark");
});

describe("PortfolioPreviewClient", () => {
  it("renders the exact baseline with dark theme and zero network requests", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(<PortfolioPreviewClient />);

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(screen.getByTestId("portfolio-page")).toBeVisible();
    expect(screen.getByText("Known net worth")).toBeVisible();
    expect(screen.getByTestId("portfolio-total")).toHaveTextContent(
      "$1,182.76",
    );

    const header = screen.getByTestId("portfolio-total").closest("header")!;
    expect(within(header).getByText("deposited")).toBeVisible();
    expect(within(header).getByText("$15.74")).toBeVisible();

    expect(screen.getByRole("button", { name: "Tokens 11" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Positions 2" })).toBeVisible();

    const positions = screen.getByTestId("portfolio-positions");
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
    expect(Math.round(totalFromWallets * 100) / 100).toBe(1182.76);

    render(<PortfolioPreviewClient />);
    fireEvent.click(screen.getByRole("button", { name: "Choose wallet" }));
    const menu = screen.getByRole("dialog", { name: "Choose wallet" });
    expect(within(menu).getByText("8 wallets")).toBeVisible();
    expect(within(menu).getAllByText(/Agent wallet/)).toHaveLength(2);
    expect(within(menu).getAllByText("Watch only")).toHaveLength(3);
    expect(within(menu).getByText("MetaMask")).toBeVisible();
    expect(within(menu).getByText("Rabby")).toBeVisible();
    expect(within(menu).getByText("Phantom")).toBeVisible();

    fireEvent.click(within(menu).getByRole("button", { name: /Yield agent/ }));
    expect(screen.getByTestId("portfolio-total")).toHaveTextContent("$125.26");
  });

  it("supports interactive chain filtering", () => {
    render(<PortfolioPreviewClient />);
    fireEvent.click(screen.getByRole("button", { name: "Filter by chain" }));
    fireEvent.click(screen.getByRole("button", { name: /Arbitrum/ }));
    expect(screen.getByTestId("portfolio-total")).toHaveTextContent("$195.41");
    expect(screen.getByRole("button", { name: "Positions 1" })).toBeVisible();
    expect(
      within(screen.getByTestId("portfolio-positions")).getByText("Fluid"),
    ).toBeVisible();
  });
});
