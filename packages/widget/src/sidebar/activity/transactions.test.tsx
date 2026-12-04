import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BaseIcon, SolanaIcon } from "@/icons/chain-icons";
import type { ActivityTransaction } from "./model";
import { ToSignWell, TransactionCard } from "./transactions";
import { balanceChangeNetwork } from "./presentation";
import { CircleIcon } from "@/icons/ui-icons";
import { hasIcon } from "@/test/icon-glyph";

function renderTransaction(overrides: Partial<ActivityTransaction>) {
  return render(
    <TransactionCard
      transaction={{
        id: "transaction",
        turnId: "turn",
        family: "svm",
        label: "Send SOL to self",
        kind: "transfer",
        raw: {},
        stage: "staged",
        ...overrides,
      }}
      executing={false}
      current={false}
    />,
  );
}

describe("transaction network chip", () => {
  it.each<[Partial<ActivityTransaction>, string, typeof SolanaIcon]>([
    [{ cluster: "mainnet-beta" }, "Solana", SolanaIcon],
    [{ cluster: "mainnet" }, "Solana", SolanaIcon],
    [{ cluster: "devnet" }, "Solana Devnet", SolanaIcon],
    [{ cluster: "testnet" }, "Solana Testnet", SolanaIcon],
    [{ cluster: "solana:mainnet" }, "Solana", SolanaIcon],
    [{ cluster: "solana:devnet" }, "Solana Devnet", SolanaIcon],
    [{ cluster: "solana:testnet" }, "Solana Testnet", SolanaIcon],
    [{ cluster: undefined }, "Solana", SolanaIcon],
    [{ cluster: "localnet", stage: "committed" }, "localnet", SolanaIcon],
    [{ family: "evm", chainId: 8453 }, "Base", BaseIcon],
  ])("shows the network for %j as %s", (overrides, label, Icon) => {
    renderTransaction(overrides);

    const chip = screen.getByTitle(label).parentElement;
    expect(chip).toHaveTextContent(label);
    expect(chip?.querySelector("svg")?.outerHTML).toBe(
      render(<Icon className="size-3 shrink-0" />).container.innerHTML,
    );
  });

  it("names a Solana balance change's network like the card does", () => {
    const network = (cluster: string) =>
      balanceChangeNetwork(
        { asset: "native", amount: "1", cluster } as never,
        { type: "execute_svm" } as never,
      );
    expect(network("mainnet-beta")).toBe("Solana");
    expect(network("solana:mainnet")).toBe("Solana");
    expect(network("devnet")).toBe("Solana Devnet");
  });

  it("keeps the generic fallback for an unknown EVM chain", () => {
    renderTransaction({ family: "evm", chainId: 999999 });

    const chip = screen.getByTitle("Chain 999999").parentElement;
    expect(chip).toHaveTextContent("Chain 999999");
    expect(hasIcon(chip, CircleIcon)).toBe(true);
  });

  it("shows the same phases and chip layout for a Solana signature", () => {
    renderTransaction({ kind: "signature", stage: "committed" });
    const card = screen.getByTestId("activity-transaction");
    // Nothing checks a Solana message, so there is no Check phase to show.
    for (const phase of ["Stage", "Commit", "Signed"])
      expect(card).toHaveTextContent(phase);
    expect(card).not.toHaveTextContent(/Check|Simulate/);
    expect(screen.getByTitle("Solana")).toBeInTheDocument();
  });

  it("keeps the last phase labelled Signed, from Commit Service's state", () => {
    render(
      <TransactionCard
        transaction={{
          id: "transaction",
          turnId: "turn",
          family: "evm",
          label: "Swap",
          kind: "swap",
          raw: {},
          stage: "committed",
        }}
        executing={false}
        current={false}
      />,
    );
    const card = screen.getByTestId("activity-transaction");
    expect(card).toHaveTextContent("Signed");
    expect(screen.getByTitle("Not yet signed")).toBeInTheDocument();
  });
});

describe("transaction card title", () => {
  it("two_line_label_shows_only_the_title_and_keeps_details_on_hover", () => {
    const label =
      "Aave supply\npool.supply(asset: usdc, amount: 1000000, onBehalfOf: wallet, referralCode: 0); integers in base units";
    renderTransaction({ family: "evm", chainId: 8453, label, kind: "call" });
    const heading = screen.getByTitle(/^Aave supply/);
    expect(heading.title).toBe(label);
    expect(heading).toHaveTextContent(/^Aave supply$/);
  });
});

describe("ToSignWell cap", () => {
  afterEach(() => vi.restoreAllMocks());
  const cards = (count: number) =>
    Array.from({ length: count }, (_, index) => (
      <TransactionCard
        key={index}
        transaction={{
          id: `tx-${index}`,
          turnId: "turn",
          family: "evm",
          chainId: 8453,
          label: "Transfer ETH to self",
          kind: "transfer",
          raw: {},
          stage: "simulated",
        }}
        executing={false}
        current
      />
    ));

  it("lists up to the cap in place, with no scroll box or hint", () => {
    render(<ToSignWell max={3}>{cards(3)}</ToSignWell>);
    const well = screen.getByRole("region", {
      name: "Transactions to sign, in signing order",
    });
    expect(well).not.toHaveAttribute("tabindex");
    expect(well.style.maxHeight).toBe("");
    expect(screen.getAllByTestId("activity-transaction")).toHaveLength(3);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("past the cap, scrolls the rest inside a focusable box and says how many are below", () => {
    // jsdom has no layout: 5 rows of 84 px in a 280 px box, at the top.
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(420);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(280);
    render(<ToSignWell max={3}>{cards(5)}</ToSignWell>);
    const well = screen.getByRole("region", {
      name: "Transactions to sign, in signing order: 5, 3 shown at a time",
    });
    expect(well).toHaveAttribute("tabindex", "0");
    expect(well.className).toMatch(/\boverflow-y-auto\b/);
    // Three rows and a peek of the fourth; the box never grows past that.
    expect(well.style.maxHeight).toBe(`${3 * 84 + 28}px`);
    expect(screen.getAllByTestId("activity-transaction")).toHaveLength(5);
    expect(
      screen.getByRole("button", { name: "+2 more to sign" }),
    ).toBeInTheDocument();
    const fade = well.parentElement!.querySelector(
      '[data-scroll-fade="bottom"]',
    )!;
    expect(fade.className).toContain("opacity-100");

    // Scrolled to the end: the hint offers the way back, the fade goes.
    well.scrollTop = 140;
    fireEvent.scroll(well);
    expect(
      screen.getByRole("button", { name: "All 5 shown · back to top" }),
    ).toBeInTheDocument();
    expect(fade.className).toContain("opacity-0");
  });
});
