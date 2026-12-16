import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { buildTraceItems, portfolioReadScope } from "@aomi-labs/client/trace";
import { amount, BASE, count, ETHEREUM, step } from "@/test/trace-fixtures";
import { PackageMark } from "@/icons/package-mark";
import { FactLabel } from "./reference-preview/labels";
import { TraceAttributionContext } from "./trace-attribution";
import type { DisplayToolPart } from "./trace-burst";
import { stepView, traceArgs } from "./trace-display";
import { WorkingTrace } from "./working-trace";

const address = "0x" + "ab".repeat(20);
const wallets = [
  { id: "1", name: "Rabby", brand: "Rabby", addresses: [address] },
  { id: "2", name: "Phantom", brand: "Phantom", addresses: ["SolWallet"] },
];
const privateIcon = "/api/account/packages/42/icon";
const packages = [
  {
    id: "aomi/fluid",
    label: "Fluid",
    Icon: () => <PackageMark iconUrl={privateIcon} />,
  },
];
const display = step("Checked", "portfolio holdings", {
  icon: "glyph:wallet",
  chips: [count(2, "wallets")],
});
const eth = { group: "eth", symbol: "ETH", icon: "token:eth", usd: 0.006 };
const read = {
  wallet: address.toUpperCase(),
  tokens: {
    valued: [
      eth,
      eth,
      { group: "usdc", symbol: "USDC", icon: "token:usdc", usd: 3 },
    ],
    unverified: [{ symbol: "UNVERIFIED" }],
    suspected_spam: [{ symbol: "SPAM" }],
  },
  packages: [
    {
      package: "aomi/fluid",
      name: "Fluid",
      positions: [
        { key: "a", usd: 0.3 },
        { key: "b", usd: 0, legs: [{ usd: 3 }, { usd: 3 }] },
        { key: "c", usd: 0.002 },
      ],
    },
  ],
};
const result = {
  wallets: [
    read,
    {
      wallet: "SolWallet",
      tokens: { valued: [{ group: "dust", symbol: "DUST", usd: 0.001 }] },
      packages: [],
    },
  ],
};

describe("portfolio read", () => {
  it("shows linked wallets while checking, excluding watches and respecting explicit scope", () => {
    const known = wallets.map((w) => ({ ...w, controlled: w.addresses }));
    const pending = { ...display, chips: [] };
    const scope = portfolioReadScope(pending, {}, [
      ...known,
      { id: "watch", addresses: ["watched"] },
    ]);
    expect(scope?.chips).toMatchObject([
      {
        label: "2 wallets",
        marks: [{ icon: "wallet:Rabby" }, { icon: "wallet:Phantom" }],
      },
    ]);
    expect(
      portfolioReadScope(pending, { wallet: "SolWallet" }, known)?.chips,
    ).toMatchObject([{ kind: "wallet", label: "Phantom" }]);
  });
  it("uses only the named address in a linked group and never widens an unknown ID", () => {
    const pending = { ...display, chips: [] };
    const owners = [
      {
        id: "pair",
        name: "Savings",
        walletIds: ["w_1", "w_2"],
        addresses: [address, "SolWallet"],
        controlled: [address, "SolWallet"],
      },
      { id: "other", addresses: ["Other"], controlled: ["Other"] },
    ];
    const scope = (wallet_id: string) =>
      portfolioReadScope(pending, JSON.stringify({ wallet_id }), owners);
    expect(scope("w_2")?.chips).toMatchObject([
      { kind: "wallet", label: "Savings", address: "SolWallet" },
    ]);
    expect(scope("w_unknown")).toBe(pending);
  });
  it.each(["balance", "holdings", "positions"])(
    "keeps the host details of a %s read",
    (view) => {
      const pending = { ...display, chips: [] };
      const args = { view, wallet: address };
      expect(portfolioReadScope(pending, JSON.stringify(args), wallets)).toBe(
        pending,
      );
      const row = stepView(
        "portfolio_read",
        display,
        true,
        JSON.stringify({ ...result, view }),
        wallets,
      );
      expect(row.display).toBe(display);
      expect(row.portfolio).toBeUndefined();
    },
  );

  it("labels chain IDs in multichain detail rows without replacing meaningful labels", () => {
    const chip = amount(BASE, "1", "ETH");
    const multi = {
      ...display,
      chips: [count(2, "chains")],
      details: [
        { label: "Balance", chip: amount(ETHEREUM, "1", "ETH") },
        { label: BASE.chain, chip },
        { label: "Available", chip },
      ],
    };
    for (const name of ["portfolio_read", "historical_read"]) {
      const row = stepView(name, multi, true, { view: "holdings" });
      expect(row.display?.details?.map((d) => d.label)).toEqual([
        "Ethereum",
        "Base",
        "Available",
      ]);
    }
  });

  it("keeps the host balance label when only one chain was read", () => {
    const single = {
      ...display,
      chips: [BASE],
      details: [{ label: "Balance", chip: amount(BASE, "1", "ETH") }],
    };
    expect(
      stepView("portfolio_read", single, true, { view: "holdings" }).display,
    ).toBe(single);
  });

  it("shows stacked identities and expands to a titled step, including one plain logo for two positions in one protocol", () => {
    const tool: DisplayToolPart = {
      type: "tool-call",
      toolName: "portfolio_read",
      toolCallId: "one",
      args: {},
      argsText: "{}",
      result,
      display,
    };
    const items = buildTraceItems([tool], []);
    const { container } = render(
      <TraceAttributionContext.Provider value={{ wallets, packages }}>
        <WorkingTrace running={false} outcome="complete" items={items} />
      </TraceAttributionContext.Provider>,
    );
    const line = container.querySelector<HTMLButtonElement>(
      ".aui-trace-burst > button",
    )!;
    expect(
      [...line.querySelectorAll("[data-chip]")].map((c) => c.textContent),
    ).toEqual(["2 wallets", "2 tokens", "2 positions"]);
    expect(
      [...line.querySelectorAll("[data-wallet-pile] [title]")].map((c) =>
        c.getAttribute("title"),
      ),
    ).toEqual(["Rabby", "Phantom"]);
    expect(
      line.querySelectorAll("[data-token-pile] [data-token-mark]"),
    ).toHaveLength(2);
    expect(
      line
        .querySelector("[data-position-pile] [data-package-icon]")
        ?.getAttribute("data-package-icon"),
    ).toContain(privateIcon);
    fireEvent.click(line);
    expect(
      container.querySelector(".aui-working-step-header"),
    ).toHaveTextContent("Checked holdings");
    expect(container.querySelector('[data-testid="trace-details"]')).toBeNull();
    expect(container.querySelector("pre")).toBeNull();
    expect(container.textContent).not.toMatch(
      /Tokens|Protocols|Address|SPAM|UNVERIFIED|DUST/,
    );
    expect(container.querySelector("[data-position-pile] .ring-2")).toBeNull();
    expect(
      container.querySelectorAll("[data-token-pile] .ring-2"),
    ).toHaveLength(2);
  });
  it("keeps a single wallet's historical label and limits the token pile", () => {
    const wallet = {
      kind: "wallet",
      icon: "wallet:Rabby",
      label: "Savings",
      address,
    } as const;
    const tokens = {
      valued: Array.from({ length: 5 }, (_, i) => ({
        group: String(i),
        symbol: String(i),
        icon: "token:" + i,
        usd: i + 1,
      })),
    };
    const view = stepView(
      "portfolio_read",
      { ...display, chips: [wallet] },
      true,
      JSON.stringify({ wallets: [{ ...read, tokens }] }),
      wallets,
    );
    expect(view.chips[0]).toEqual(wallet);
    expect(view.chips[1]).toMatchObject({
      label: "5 tokens",
      marks: [{ symbol: "4" }, { symbol: "3" }, { symbol: "2" }],
    });
  });
  it("labels failed reads and hides only unused top-level arguments in details", () => {
    const failed = stepView("portfolio_read", display, true, {
      ...result,
      is_error: true,
    });
    expect(failed.title).toBe("Portfolio read failed");
    const args = JSON.stringify({
      topic: "Checked Fluid",
      view: "positions",
      limit: 100,
      fresh: false,
      mint: null,
    });
    expect(JSON.parse(traceArgs("portfolio_read", args)!)).toEqual({
      view: "positions",
      limit: 100,
      fresh: false,
    });
    expect(traceArgs("other", args)).toBe(args);
    expect(traceArgs("portfolio_read", "{")).toBe("{");
  });
  it("keeps the host display for pending, failed, incomplete or unrelated reads", () => {
    for (const view of [
      stepView("portfolio_read", display, false, result),
      stepView("portfolio_read", display, true, { ...result, is_error: true }),
      stepView("portfolio_read", display, true, { wallets: [{}] }),
      stepView("other", display, true, result),
    ])
      expect(view.display).toBe(display);
  });
  it("renders a recognized Fluid contract using the account's icon", () => {
    const { container, getByText } = render(
      <TraceAttributionContext.Provider value={{ packages }}>
        <FactLabel
          fact={{
            chip: {
              kind: "contract",
              name: "Fluid USD Coin",
              label: "Fluid",
              icon: "package:aomi/fluid",
              address,
              chain: "eip155:8453",
            },
          }}
        />
      </TraceAttributionContext.Provider>,
    );
    expect(
      container
        .querySelector("[data-package-icon]")
        ?.getAttribute("data-package-icon"),
    ).toContain(privateIcon);
    fireEvent.click(getByText("Fluid"));
    expect(getByText("Fluid USD Coin")).toBeTruthy();
    expect(
      document.querySelectorAll('[data-package-icon$="' + privateIcon + '"]')
        .length,
    ).toBeGreaterThanOrEqual(2);
  });
});
