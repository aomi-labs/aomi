import { fireEvent, render, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildTraceItems } from "@aomi-labs/client/trace";

import { NetworkIcon } from "@/icons/ui-icons";
import { ClockIcon } from "@/icons/ui-icons";
import { hasIcon } from "@/test/icon-glyph";
import { TraceAttributionContext } from "./trace-attribution";
import type { Display, DisplayChip } from "@aomi-labs/client";
import {
  address,
  allowance,
  amount,
  BASE,
  contract,
  count,
  SCENARIOS,
  scenarioParts,
  shown,
  SOLANA_UNKNOWN,
  status,
  text,
  wallet,
  type Scenario,
} from "@/test/trace-fixtures";
import type { DisplayToolPart } from "./trace-burst";
import { WorkingTrace } from "./working-trace";

vi.mock("./markdown-text", async () => {
  const { useMessagePartText } = await vi.importActual<
    typeof import("@assistant-ui/react")
  >("@assistant-ui/react");
  return {
    MarkdownText: () => <span>{useMessagePartText().text}</span>,
  };
});

const MorphoMark = ({ className }: { className?: string }) => (
  <svg data-testid="morpho-mark" className={className} />
);

function renderScenario(scenario: Scenario) {
  const items = buildTraceItems(scenarioParts(scenario), []);
  const view = render(
    <TraceAttributionContext.Provider
      value={{
        packages: [{ id: "aomi/morpho", label: "Morpho", Icon: MorphoMark }],
      }}
    >
      <WorkingTrace
        running={false}
        outcome="complete"
        items={items}
        revealed={items.length}
      />
    </TraceAttributionContext.Provider>,
  );
  const bursts = [
    ...view.container.querySelectorAll<HTMLElement>(".aui-trace-burst"),
  ];
  return { ...view, bursts };
}

/** A burst's folding line: every burst has one, one step or many. */
const lineOf = (burst: HTMLElement) =>
  burst.querySelector<HTMLButtonElement>(":scope > button[aria-expanded]")!;

/** The first step row of the page: the open burst's, below its line. */
const firstRow = (container: HTMLElement) =>
  within(container.querySelector<HTMLElement>(".aui-working-step")!);

describe("the playground scenarios, rendered from display", () => {
  for (const scenario of SCENARIOS) {
    it(scenario.name, () => {
      const { bursts } = renderScenario(scenario);
      expect(bursts).toHaveLength(scenario.lines.length);
      bursts.forEach((burst, index) => {
        const line = lineOf(burst);
        expect(line.querySelector("[data-fit-text]")).toHaveTextContent(
          scenario.lines[index]!,
        );
        const chip = line.querySelector('[data-testid="trace-result-chip"]');
        if (scenario.results[index] === undefined) expect(chip).toBeNull();
        else expect(chip).toHaveTextContent(scenario.results[index]!);
        // The Result chip is for the folded line only.
        fireEvent.click(line);
        expect(
          line.querySelector('[data-testid="trace-result-chip"]'),
        ).toBeNull();
      });
    });
  }

  it("counts every step, group members included, on the line", () => {
    const { bursts } = renderScenario(SCENARIOS[2]!);
    expect(lineOf(bursts[0]!)).toHaveTextContent("10 steps");
  });

  it("opens a group row into its members, the ones that found something first", () => {
    const { bursts } = renderScenario(SCENARIOS[2]!);
    fireEvent.click(lineOf(bursts[0]!));
    const rows = bursts[0]!.querySelectorAll(".aui-working-step");
    // The 9 lookups fold into one row; the quiet cluster check stays apart.
    expect(rows).toHaveLength(2);
    const group = within(rows[0] as HTMLElement);
    expect(group.getByText("Checked 9 USDT balances")).toBeTruthy();
    expect(
      [...rows[0]!.querySelectorAll("[data-chip]")].map((c) => c.textContent),
    ).toEqual(["3 chains", "0.4593 USDT", "8 empty"]);
    expect(rows[1]).toHaveAttribute("data-quiet", "true");
    fireEvent.click(group.getByText("Checked 9 USDT balances"));
    const members = bursts[0]!.querySelector(
      '[data-testid="trace-group-members"]',
    )!;
    expect(members.children).toHaveLength(9);
    expect(members.children[0]).toHaveTextContent("RabbyBase0.4593 USDT");
    expect(members.children[1]!.querySelector("button")).toHaveClass(
      "text-aomi-muted",
    );
    // Each member opens its own call's raw detail.
    const first = members.children[0]!.querySelector("button")!;
    expect(first).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(first);
    expect(members.children[0]!.querySelectorAll("pre")).toHaveLength(2);
    expect(members.children[1]!.querySelectorAll("pre")).toHaveLength(0);
  });

  it("shows a counterparty contract with its package and address", () => {
    const { bursts, getByText } = renderScenario(SCENARIOS[3]!);
    fireEvent.click(lineOf(bursts[1]!));
    const row = getByText("Approve WETH for LI.FI Diamond").closest(
      ".aui-working-step",
    )!;
    const chip = row.querySelector('[data-chip="contract"]')!;
    expect(chip).toHaveTextContent("LI.FI Diamond");
    expect(chip).toHaveAttribute("title", "LI.FI Diamond · 0x1231…4EaE");
  });

  it("leads a package's burst with its Library icon", () => {
    const { bursts } = renderScenario(SCENARIOS[1]!);
    expect(
      lineOf(bursts[1]!).querySelector('[data-testid="morpho-mark"]'),
    ).not.toBeNull();
  });

  it("shows Solana chains and a wallet waiting to sign", () => {
    const { bursts } = renderScenario(SCENARIOS[4]!);
    const sign = bursts[1]!;
    // One step folds like many: its line, then the row once opened.
    expect(lineOf(sign)).toHaveTextContent("Asked you to sign 2 transactions");
    fireEvent.click(lineOf(sign));
    expect(
      [...sign.querySelectorAll("[data-chip]")].map((c) => c.textContent),
    ).toEqual(["Phantom", "Solana", "Awaiting signature"]);
    // The wallet stays the lead mark; waiting is a muted mark after the title.
    const marker = sign.querySelector(
      ".aui-working-step-header > span:first-child",
    )!;
    expect(hasIcon(marker as HTMLElement, ClockIcon)).toBe(false);
    expect(sign.querySelector('[data-status="waiting"]')).toHaveClass(
      "text-aomi-muted",
    );
    expect(sign.querySelector(".aui-working-step-header")).toHaveTextContent(
      "Waiting",
    );
  });

  it("keeps every label on one line at any width", () => {
    const { container, bursts } = renderScenario(SCENARIOS[1]!);
    fireEvent.click(lineOf(bursts[1]!));
    container.style.width = "280px";
    for (const title of container.querySelectorAll(
      ".aui-working-step-header > span:nth-child(2)",
    )) {
      expect(title).toHaveClass("truncate");
      expect(title.className).not.toMatch(/line-clamp|whitespace-normal/);
    }
    for (const chip of container.querySelectorAll("[data-chip]")) {
      expect(chip).toHaveClass("whitespace-nowrap");
      expect(chip.lastElementChild).toHaveClass("truncate");
    }
    for (const line of container.querySelectorAll("[data-fit-text] > span")) {
      expect(line).toHaveClass("truncate");
      expect(line.className).not.toMatch(/line-clamp|whitespace-normal/);
    }
    expect(lineOf(bursts[1]!).querySelector('[data-flip="count"]')).toHaveClass(
      "whitespace-nowrap",
    );
  });
});

describe("a step the host sent no display for", () => {
  it("is a plain row: its tool name and how it ended", () => {
    const parts = [
      {
        type: "tool-call" as const,
        toolCallId: "a",
        toolName: "evm_get_block",
        args: {},
        argsText: "{}",
        result: { error: "Rpc unavailable" },
      },
      {
        type: "tool-call" as const,
        toolCallId: "b",
        toolName: "evm_get_logs",
        args: {},
        argsText: "{}",
        result: { ok: true },
      },
    ] satisfies DisplayToolPart[];
    const { container } = render(
      <WorkingTrace
        running={false}
        outcome="complete"
        items={buildTraceItems(parts, [])}
        revealed={2}
      />,
    );
    expect(
      [...container.querySelectorAll(".aui-working-step")].map(
        (row) => row.textContent,
      ),
    ).toEqual(["evm_get_blockFailed", "evm_get_logsFinished"]);
    // With no phrase to join, the line counts the steps.
    expect(container.querySelector("[data-fit-text]")).toHaveTextContent(
      "2 steps",
    );
    expect(container.querySelectorAll("[data-chip]")).toHaveLength(0);
    expect(container.querySelector('[data-status="failed"]')).toHaveClass(
      "text-aomi-muted",
    );
    expect(container.querySelector(".text-aomi-danger")).toBeNull();
  });
});

describe("review scenarios, rendered", () => {
  const part = (
    id: string,
    display: Display,
    extra: Partial<DisplayToolPart> = {},
  ): DisplayToolPart => ({
    type: "tool-call",
    toolCallId: id,
    toolName: `tool_${id}`,
    args: { id },
    argsText: `{"id":"${id}"}`,
    result: { ok: id },
    display,
    ...extra,
  });
  const renderParts = (parts: DisplayToolPart[], running = false) =>
    render(
      <WorkingTrace
        running={running}
        outcome={running ? undefined : "complete"}
        items={buildTraceItems(parts, [])}
        revealed={parts.length}
      />,
    );
  const balance = shown(
    "Checked ETH balance",
    { verb: "Checked", noun: "ETH balance" },
    3,
    "token:eth",
    [BASE, wallet("rabby", "Rabby")],
  );

  it("B1: a progress update is a running call, completion its answer", () => {
    const update = part("1", balance, {
      result: { status: "working" },
      running: true,
    });
    const view = renderParts([update], true);
    expect(
      firstRow(view.container).getByText("Checked ETH balance…"),
    ).toBeTruthy();
    expect(view.queryByText("Checked ETH balance")).toBeNull();
    view.rerender(
      <WorkingTrace
        running={false}
        outcome="complete"
        items={buildTraceItems([{ ...update, running: false }], [])}
        revealed={1}
      />,
    );
    expect(
      firstRow(view.container).getByText("Checked ETH balance"),
    ).toBeTruthy();
  });

  it("B6: a member keeps its own chips, and an amount shows once", () => {
    const group = {
      key: "g:3b8f2a6c1d09e754",
      running: "Checking holdings ×{n}",
      done: "Checked holdings ×{n}",
    };
    const holdings = (name: string, chip: DisplayChip, who = true) =>
      shown(
        "Checked holdings",
        { verb: "Checked", noun: "holdings" },
        3,
        "glyph:coins",
        who ? [BASE, chip, wallet("rabby", name)] : [BASE, chip],
        { group },
      );
    const { container } = renderParts([
      part("a", holdings("A", count(6, "tokens"))),
      part("b", holdings("B", count(2, "tokens"))),
      part("c", holdings("C", amount(BASE, "5", "USDC"), false)),
    ]);
    fireEvent.click(lineOf(container.querySelector(".aui-trace-burst")!));
    fireEvent.click(firstRow(container).getByText("Checked holdings ×3"));
    const members = container.querySelector(
      '[data-testid="trace-group-members"]',
    )!;
    expect(members.children[0]).toHaveTextContent("ABase6 tokens");
    expect(members.children[2]).toHaveTextContent("Checked holdingsBase5 USDC");
    expect(members.children[2]!.textContent!.match(/5 USDC/g)).toHaveLength(1);
  });

  it("TD-HOST5: an approve row shows the allowance after the chain, on one line", () => {
    const approve = (chip: DisplayChip) =>
      shown(
        "Approve USDC for Aave pool",
        { verb: "Prepared", noun: "USDC approval" },
        1,
        "glyph:approve",
        [BASE, chip, contract(BASE, "aomi/aave", "Aave pool", "0xpool")],
      );
    for (const [chip, label] of [
      [allowance(BASE, "USDC"), "all USDC"],
      [allowance(BASE, "USDC", "5"), "5 USDC"],
    ] as const) {
      const { container, unmount } = renderParts([part("a", approve(chip))]);
      const chips = [...container.querySelectorAll<HTMLElement>("[data-chip]")];
      expect(chips.map((node) => node.textContent)).toEqual([
        "Base",
        label,
        "Aave pool",
      ]);
      expect(chips[1]).toHaveClass("whitespace-nowrap");
      expect(chips[1]!.lastElementChild).toHaveClass("truncate");
      unmount();
    }
  });

  it("TD-HOST6: a Solana step with no recorded cluster reads Solana, no cluster, tokens as addresses", () => {
    const mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    const { container } = renderParts([
      part(
        "a",
        shown(
          "Checked token balance",
          { verb: "Checked", noun: "token balance" },
          3,
          "glyph:coins",
          [SOLANA_UNKNOWN, address(SOLANA_UNKNOWN, mint, "EPjF…Dt1v")],
        ),
      ),
    ]);
    const chips = [...container.querySelectorAll<HTMLElement>("[data-chip]")];
    expect(chips.map((node) => node.textContent)).toEqual([
      "Solana",
      "EPjF…Dt1v",
    ]);
    expect(chips[0]).toHaveAttribute("title", "Solana");
    expect(chips[0]).toHaveClass("whitespace-nowrap");
    expect(chips[0]!.lastElementChild).toHaveClass("truncate");
    // The host contract's generic chain mark, not Solana's (no cluster claim).
    const generic = render(<NetworkIcon />).container.querySelector("svg")!;
    expect(chips[0]!.querySelector("svg")!.innerHTML).toBe(generic.innerHTML);
    expect(chips[0]!.querySelector("svg")).toHaveClass("text-aomi-fg");
    expect(container.textContent).not.toMatch(/mainnet|devnet|unknown/i);
  });

  it("TD-HOST6: NFT approvals show the host's words and no amount", () => {
    const nft = (title: string, chip?: DisplayChip) =>
      shown(title, { verb: "Prepared", noun: "approval" }, 1, "glyph:approve", [
        BASE,
        ...(chip ? [chip] : []),
        contract(BASE, "aomi/opensea", "Seaport", "0xseaport"),
      ]);
    for (const [title, chip, label] of [
      [
        "Approve all Pudgy items",
        text("glyph:approve", "all items"),
        "all items",
      ],
      [
        "Approve Pudgy for Seaport",
        text("glyph:approve", "#4521 or 4521 raw"),
        "#4521 or 4521 raw",
      ],
      ["Revoke Pudgy approval", undefined, undefined],
    ] as const) {
      const { container, getByText, unmount } = renderParts([
        part("a", nft(title, chip)),
      ]);
      expect(getByText(title)).toBeTruthy();
      const chips = [...container.querySelectorAll<HTMLElement>("[data-chip]")];
      expect(chips.map((node) => node.dataset.chip)).not.toContain("amount");
      if (label) {
        const shownChip = chips.find((node) => node.textContent === label)!;
        expect(shownChip).toHaveAttribute("data-chip", "text");
        expect(shownChip).toHaveClass("whitespace-nowrap");
      }
      unmount();
    }
  });

  it("TD-HOST5: group keys are opaque: equal keys fold, anything else stays apart", () => {
    const read = (key: string, name: string) =>
      shown(
        "Checked holdings",
        { verb: "Checked", noun: "holdings" },
        3,
        "glyph:coins",
        [BASE, count(2, "tokens"), wallet("rabby", name)],
        {
          group: {
            key,
            running: "Checking holdings ×{n}",
            done: "Checked holdings ×{n}",
          },
        },
      );
    const { container, queryByText } = renderParts([
      part("a", read("g:00000000000000a1", "A")),
      part("b", read("g:00000000000000a1", "B")),
      part("c", read("g:00000000000000A1", "C")),
      part("d", read("g:00000000000000a1", "D")),
    ]);
    fireEvent.click(lineOf(container.querySelector(".aui-trace-burst")!));
    expect(queryByText("Checked holdings ×3")).toBeTruthy();
    expect(queryByText("Checked holdings ×4")).toBeNull();
  });

  it("B9: a contract chip drops a logo the lead already shows, keeps a distinct one", () => {
    const own = contract(BASE, "aomi/aave", "Aave pool", "0xpool");
    const other = contract(BASE, "aomi/uniswap", "Uniswap router", "0xrouter");
    const read = (chip: DisplayChip) =>
      shown(
        "Read pool",
        { verb: "Read", noun: "pool", owner: "Aave" },
        2,
        "package:aomi/aave",
        [BASE, chip],
      );
    const { container } = renderParts([part("1", read(own))]);
    const chip = container.querySelector('[data-chip="contract"]')!;
    expect(chip.querySelector("svg, [data-package-mark]")).toBeNull();
    expect(chip).toHaveTextContent("Aave pool");
    expect(chip).toHaveAttribute("title", "Aave pool · 0xpool");
    const second = renderParts([part("2", read(other))]);
    expect(
      second.container
        .querySelector('[data-chip="contract"]')!
        .querySelector("svg, span[style], [data-package-mark]"),
    ).not.toBeNull();
  });

  it("B9: a failed package row keeps its logo; the failure is a muted mark", () => {
    const failed = shown(
      "Read pool",
      { verb: "Read", noun: "pool", owner: "Morpho" },
      2,
      "package:aomi/morpho",
      [BASE, status("failed", "Failed")],
      {
        result: { kind: "problem", chip: status("failed", "Rpc unavailable") },
      },
    );
    const { container } = render(
      <TraceAttributionContext.Provider
        value={{
          packages: [{ id: "aomi/morpho", label: "Morpho", Icon: MorphoMark }],
        }}
      >
        <WorkingTrace
          running={false}
          outcome="complete"
          items={buildTraceItems([part("1", failed)], [])}
          revealed={1}
        />
      </TraceAttributionContext.Provider>,
    );
    const marker = container.querySelector(
      ".aui-working-step-header > span:first-child",
    )!;
    expect(marker.querySelector('[data-testid="morpho-mark"]')).not.toBeNull();
    expect(container.querySelector('[data-status="failed"]')).toHaveClass(
      "text-aomi-muted",
    );
  });
});
