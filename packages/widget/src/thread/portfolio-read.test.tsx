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
    const known = wallets.map((w) => ({ ...w, walletIds: ["w_" + w.id] }));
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
      },
      { id: "other", addresses: ["Other"], walletIds: ["w_3"] },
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
  it("shows a partial position scan even with zero matches", () => {
    const data = {
      view: "positions",
      total_matching: 0,
      wallets: [
        { chains: [{ coverage: "full" }] },
        { chains: [{ coverage: "partial", note: "do not show" }] },
      ],
    };
    const limited = stepView(
      "portfolio_read",
      display,
      true,
      JSON.stringify(data),
    );
    const label = "No matches · data incomplete";
    expect(limited.outcome).toBe("success");
    expect(limited.chips.at(-1)).toMatchObject({
      label,
      icon: "glyph:warning",
    });
    expect(JSON.stringify(limited)).not.toContain("do not show");
    const presented = { ...display, chips: [...limited.chips] };
    expect(stepView("portfolio_read", presented, true, data).chips).toEqual(
      limited.chips,
    );
    const other = { ...data, total_matching: 2 };
    expect(
      stepView("portfolio_read", display, true, other).chips.at(-1)?.label,
    ).toBe("Incomplete data");
    const full = { ...data, wallets: [data.wallets[0]] };
    expect(
      stepView("portfolio_read", display, true, full).chips.at(-1)?.label,
    ).toBe("No matching positions");
    expect(stepView("portfolio_read", display, false, data).chips).toEqual(
      display.chips,
    );
    expect(
      stepView(
        "portfolio_read",
        display,
        true,
        JSON.stringify(data).slice(0, -1),
      ).chips,
    ).toEqual(display.chips);
  });

  it("preserves four existing facts alongside an older scan warning", () => {
    const chips = [BASE, ETHEREUM, count(2, "tokens"), count(3, "positions")];
    const full = { ...display, chips };
    const data = { wallets: [{ chains: [{ coverage: "unread" }] }] };
    const view = stepView("portfolio_read", full, true, data);
    expect(view.chips.slice(0, 4)).toEqual(chips);
    expect(view.chips[4]).toMatchObject({
      icon: "glyph:warning",
      label: "Incomplete data",
    });
    expect(full.chips).toHaveLength(4);
  });

  it("does not claim a match from a successful empty built-in search", () => {
    const found = step("Located", "distributor", { source: "model" });
    const data = { found: false, count: 0, contracts: [] };
    const lookup = (result: unknown) =>
      stepView("evm_get_contract", found, true, result);
    const view = lookup(JSON.stringify(data));
    expect(view.title).toBe("Searched contracts");
    expect(view.outcome).toBe("success");
    expect(view.chips.at(-1)?.label).toBe("not found");
    for (const result of [
      {},
      { ...data, count: 1 },
      { ...data, found: true },
      { ...data, contracts: [{}] },
      { ...data, is_error: true },
    ])
      expect(lookup(result).chips).toEqual(found.chips);
    expect(stepView("vendor_lookup", found, true, data).title).toBe(
      found.title.done,
    );
    expect(stepView("search_tokens", found, true, { results: [] }).title).toBe(
      "Searched tokens",
    );
  });

  it("identifies a missing Solana account only on an explicit successful lookup", () => {
    const absent = { found: false };
    const missing = stepView("svm_get_account_info", display, true, absent);
    expect(missing.outcome).toBe("success");
    expect(missing.chips.at(-1)?.label).toBe("Account not found");
    for (const other of [
      {},
      { found: "false" },
      { found: true },
      { ...absent, error: "rpc" },
    ]) {
      expect(
        stepView("svm_get_account_info", display, true, other).chips,
      ).toEqual(display.chips);
    }
    expect(stepView("get_account", display, true, absent).chips).toEqual(
      display.chips,
    );
  });

  it("only identifies the host's specific stale-position failure", () => {
    const error = {
      code: "tool_call_failed",
      message: "unavailable: position needs rediscovery",
    };
    const view = (value: unknown) =>
      stepView("portfolio_read", display, true, { error: value });
    expect(view(error)).toMatchObject({
      outcome: "failed",
      title: "Position needs refresh",
    });
    for (const message of [
      error.message +
        ". Refresh positions once for package example/reader and this wallet with fresh=true and no key.",
      "position_not_found: No stored position has this key.",
      "position_not_found: run portfolio_read to find a current key",
    ]) {
      expect(view({ ...error, message }).title).toBe("Position needs refresh");
      expect(view({ ...error, message: "Other error " + message }).title).toBe(
        "Checked portfolio holdings",
      );
    }
    expect(view({ ...error, code: "unknown" }).title).toBe(
      "Checked portfolio holdings",
    );
    expect(view({ ...error, message: error.message + " xyz" }).title).toBe(
      "Checked portfolio holdings",
    );
  });

  it("labels failed reads and hides only unused top-level arguments in details", () => {
    const failed = stepView("portfolio_read", display, true, {
      ...result,
      is_error: true,
    });
    expect(failed.title).toBe("Checked portfolio holdings");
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
