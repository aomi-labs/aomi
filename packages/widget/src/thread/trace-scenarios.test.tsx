import { act, fireEvent, render, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  buildTraceItems,
  chipLabel,
  withoutRepeats,
} from "@aomi-labs/client/trace";

import { NetworkIcon } from "@/icons/ui-icons";
import { ClockIcon } from "@/icons/ui-icons";
import { hasIcon } from "@/test/icon-glyph";
import { TraceAttributionContext } from "./trace-attribution";
import type { Display, DisplayChip } from "@aomi-labs/client";
import {
  address,
  allowance,
  amount,
  balance,
  BASE,
  contract,
  count,
  problem,
  SCENARIOS,
  scenarioParts,
  SOLANA_UNKNOWN,
  status,
  step,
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
      <WorkingTrace running={false} outcome="complete" items={items} />
    </TraceAttributionContext.Provider>,
  );
  const bursts = [
    ...view.container.querySelectorAll<HTMLElement>(".aui-trace-burst"),
  ];
  return { ...view, bursts };
}

const NOT_SENT = status("pending", "Not sent");

/** A burst's header: every burst has one, one step or many. */
const lineOf = (burst: HTMLElement) =>
  burst.querySelector<HTMLButtonElement>(":scope > button[aria-expanded]")!;

const titleOf = (header: Element) =>
  header.querySelector('[data-testid="trace-burst-title"]')!;

const pillsOf = (node: Element) =>
  [...node.querySelectorAll("[data-chip]")].map((chip) => chip.textContent);

/** The chips of the page's step rows, not the closed headers'. */
const rowChips = (container: Element) => [
  ...container.querySelectorAll<HTMLElement>(".aui-working-step [data-chip]"),
];

/** The first step row of the page: the open burst's, below its line. */
const firstRow = (container: HTMLElement) =>
  within(container.querySelector<HTMLElement>(".aui-working-step")!);

describe("the playground scenarios, rendered from display", () => {
  for (const scenario of SCENARIOS) {
    it(scenario.name, () => {
      const { bursts } = renderScenario(scenario);
      const newest = scenario.parts.flatMap((part) =>
        "steps" in part
          ? [part.steps.findLast((s) => !s.quiet) ?? part.steps.at(-1)!]
          : [],
      );
      expect(bursts).toHaveLength(newest.length);
      bursts.forEach((burst, index) => {
        // Closed, the header is the newest non-quiet step's own row (a group
        // row shows its members' pills), never a join, without the chain or
        // wallet the headers above last named.
        const line = lineOf(burst);
        const { title, chips, group } = newest[index]!;
        const above = newest.slice(0, index).flatMap(({ chips }) => chips);
        expect(titleOf(line)).toHaveTextContent(title.done);
        if (!group)
          expect(pillsOf(line)).toEqual(
            withoutRepeats(chips, above).map(chipLabel),
          );
        // Open, the list below shows the pills.
        fireEvent.click(line);
        expect(pillsOf(line)).toEqual([]);
      });
    });
  }

  it("the closed header skips a quiet step for the newest one that isn't", () => {
    const { bursts } = renderScenario(SCENARIOS[2]!);
    // The burst ends on the quiet cluster check, after the folded lookups.
    const line = lineOf(bursts[0]!);
    expect(titleOf(line)).toHaveTextContent("Checked USDT balance");
    expect(line).not.toHaveTextContent("Solana cluster");
    expect(pillsOf(line)).toEqual(["0.4593 USDT"]);
  });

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
    expect(group.getByText("Checked USDT balance")).toBeTruthy();
    expect(
      [...rows[0]!.querySelectorAll("[data-chip]")].map((c) => c.textContent),
    ).toEqual(["0.4593 USDT"]);
    expect(rows[1]).toHaveAttribute("data-quiet", "true");
    fireEvent.click(group.getByText("Checked USDT balance"));
    const members = bursts[0]!.querySelector(
      '[data-testid="trace-group-members"]',
    )!;
    expect(members.children).toHaveLength(9);
    expect(members.children[0]).toHaveTextContent("RabbyBase0.4593 USDT");
    expect(members.children[1]!.querySelector("button")).toHaveClass(
      "text-aomi-muted",
    );
    // Each member opens its own call's named fields, never its raw JSON.
    const first = members.children[0]!.querySelector("button")!;
    expect(first).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(first);
    const fields = members.children[0]!.querySelector(
      '[data-testid="trace-details"]',
    );
    expect(fields).toHaveTextContent("Amount0.4593 USDTAccountRabby");
    expect(members.querySelector("pre")).toBeNull();
    expect(
      members.children[1]!.querySelector('[data-testid="trace-details"]'),
    ).toBeNull();
  });

  it("shows a counterparty contract with its package and address", () => {
    const { bursts, getByText } = renderScenario(SCENARIOS[0]!);
    fireEvent.click(lineOf(bursts[0]!));
    const row = getByText("Approve USDT for Uniswap router").closest(
      ".aui-working-step",
    )!;
    const chip = row.querySelector('[data-chip="contract"]')!;
    expect(chip).toHaveTextContent("Uniswap router");
    expect(chip).toHaveAttribute("title", "Uniswap router · 0x2626…e481");
  });

  it("shows Solana chains and a wallet waiting to sign", () => {
    const { bursts } = renderScenario(SCENARIOS[3]!);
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

  it("shows a stored swap on the preparation and on its simulation", () => {
    const out = amount(BASE, "54.79", "USDT", {
      direction: "out",
      label: "−54.79 USDT",
    });
    const received = amount(BASE, "54.51", "USDC", {
      direction: "in",
      label: "+54.51 USDC",
    });
    const { bursts } = renderScenario({
      name: "swap",
      parts: [
        {
          steps: [
            step("Prepared", "USDT swap", {
              tier: 1,
              icon: "glyph:prepare",
              chips: [BASE, text("package:aomi/swap", "Swap")],
              refs: ["call:1"],
            }),
            step("Simulated", "1 transaction", {
              tier: 1,
              icon: "glyph:simulate",
              chips: [BASE, out, received],
              result: { kind: "moved", chip: out, received },
              absorb: { kind: "simulate", into: ["call:1"] },
            }),
          ],
        },
      ],
    });
    fireEvent.click(lineOf(bursts[0]!));
    const rows = bursts[0]!.querySelectorAll(".aui-working-step");
    // Side by side, like the simulation's own row: no arrow between them.
    expect(rows[0]).toHaveTextContent("Prepared USDT swap");
    expect(pillsOf(rows[0]!)).toEqual([
      "Base",
      "Swap",
      "−54.79 USDT",
      "+54.51 USDC",
    ]);
    expect(rows[0]!.textContent).not.toContain("→");
    expect(rows[1]).toHaveTextContent("Simulated 1 transaction");
    expect(pillsOf(rows[1]!)).toEqual(["Base", "−54.79 USDT", "+54.51 USDC"]);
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
    for (const chip of container.querySelectorAll("[data-chip]"))
      expect(chip).toHaveClass("whitespace-nowrap");
    const header = lineOf(bursts[0]!);
    expect(titleOf(header).parentElement).toHaveClass("truncate");
    expect(titleOf(header).className).not.toMatch(
      /line-clamp|whitespace-normal/,
    );
    expect(header.querySelector('[data-flip="count"]')).toHaveClass(
      "whitespace-nowrap",
    );
  });

  it("a header drops the chain and wallet the headers above last named", () => {
    const { bursts } = renderScenario({
      name: "context",
      parts: [
        { steps: [balance(BASE, "3.648", "USDC")] },
        { note: "I'll check the supply." },
        {
          steps: [
            step("Simulated", "Aave USDC supply", {
              icon: "glyph:simulate",
              chips: [
                BASE,
                amount(BASE, "0.05", "USDC"),
                count(2, "transactions"),
              ],
            }),
          ],
        },
        { note: "The simulation passed." },
        {
          steps: [
            step("Requested", "Aave USDC deposit", {
              icon: "glyph:sign",
              chips: [BASE, wallet("rabby", "Rabby"), NOT_SENT],
            }),
          ],
        },
      ],
    });
    expect(bursts.map((burst) => pillsOf(lineOf(burst)))).toEqual([
      ["Base", "3.648 USDC", "Rabby"],
      ["0.05 USDC", "2 transactions"],
      // Rabby was last named two headers up, so it stays dropped.
      ["Not sent"],
    ]);
    // Open, a step row shows every pill.
    fireEvent.click(lineOf(bursts[1]!));
    expect(pillsOf(bursts[1]!.querySelector(".aui-working-step")!)).toEqual([
      "Base",
      "0.05 USDC",
      "2 transactions",
    ]);
  });

  it("a full header hides the lowest pills before its title gives way", () => {
    const PILL = 60;
    const TITLE = 200;
    let room = 0;
    // A header title fits when the line's room, less its shown pills, holds
    // it; other elements measure as fitting.
    const pillsBeside = (el: HTMLElement) =>
      el.dataset.testid === "trace-burst-title"
        ? [
            ...el
              .closest("button")!
              .querySelectorAll<HTMLElement>(
                '[data-testid="trace-burst-chips"] [data-chip]',
              ),
          ].filter((chip) => chip.style.display !== "none").length
        : undefined;
    const client = vi
      .spyOn(HTMLElement.prototype, "clientWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        const pills = pillsBeside(this);
        return pills === undefined ? 0 : Math.min(TITLE, room - pills * PILL);
      });
    const scroll = vi
      .spyOn(HTMLElement.prototype, "scrollWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        return pillsBeside(this) === undefined ? 0 : TITLE;
      });
    try {
      const simulation = step("Simulated", "Aave USDC supply", {
        icon: "glyph:simulate",
        chips: [
          BASE,
          wallet("rabby", "Rabby"),
          amount(BASE, "0.05", "USDC"),
          count(2, "transactions"),
          NOT_SENT,
        ],
      });
      const shown = (width: number, display = simulation) => {
        room = width;
        const { bursts, unmount } = renderScenario({
          name: "fit",
          parts: [{ steps: [display] }],
        });
        const header = lineOf(bursts[0]!);
        const pills = [
          ...header.querySelectorAll<HTMLElement>("[data-chip]"),
        ].filter((chip) => chip.style.display !== "none");
        const box = header.querySelector<HTMLElement>(
          '[data-testid="trace-burst-chips"]',
        )!;
        const result = {
          pills: pills.map((chip) => chip.textContent),
          boxHidden: box.style.display === "none",
        };
        unmount();
        return result;
      };
      expect(shown(TITLE + 5 * PILL).pills).toEqual([
        "Base",
        "Rabby",
        "0.05 USDC",
        "2 transactions",
        "Not sent",
      ]);
      // Context goes first (the later of equals first), then counts, then
      // the status; amounts stay longest.
      expect(shown(TITLE + 4 * PILL).pills).toEqual([
        "Base",
        "0.05 USDC",
        "2 transactions",
        "Not sent",
      ]);
      expect(shown(TITLE + 2 * PILL).pills).toEqual(["0.05 USDC", "Not sent"]);
      expect(shown(TITLE + PILL).pills).toEqual(["0.05 USDC"]);
      expect(shown(TITLE - 40)).toEqual({ pills: [], boxHidden: true });
      // A failure or the package being activated matters more than a long title.
      expect(
        shown(TITLE - 40, {
          ...simulation,
          chips: [BASE, status("failed", "Failed")],
        }).pills,
      ).toEqual(["Failed"]);
      const activation = step("Activating", "package", {
        icon: "glyph:package",
        chips: [
          BASE,
          text("package:aomi/aave", "Aave"),
          text("package:aomi/swap", "Swap"),
        ],
      });
      expect(shown(TITLE - 40, activation).pills).toEqual(["Aave"]);
    } finally {
      client.mockRestore();
      scroll.mockRestore();
    }
  });

  it("the closed header is one line: icon · title · pills · count", () => {
    const { bursts } = renderScenario(SCENARIOS[1]!);
    const header = lineOf(bursts[1]!);
    expect(header).not.toHaveClass("flex-col");
    expect(header).toHaveClass("flex", "items-center");
    const pills = header.querySelector('[data-testid="trace-burst-chips"]')!;
    // Pills sit beside the title, never shrink, and keep their size; the
    // title gives way.
    expect(pills.parentElement).toBe(header);
    expect(pills).toHaveClass("shrink-0");
    expect(pills).not.toHaveClass("flex-wrap");
    expect(titleOf(header)).toHaveClass("truncate");
    expect(
      titleOf(header).compareDocumentPosition(pills) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    for (const chip of pills.querySelectorAll("[data-chip]"))
      expect(chip).toHaveClass("h-[26px]", "type-label");
    expect(
      pills.compareDocumentPosition(
        header.querySelector('[data-flip="count"]')!,
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("open, the step rows keep the title line with every pill under it", () => {
    const { container, bursts } = renderScenario(SCENARIOS[1]!);
    fireEvent.click(lineOf(bursts[1]!));
    const steps = [
      ...container.querySelectorAll<HTMLElement>(".aui-working-step"),
    ];
    expect(steps.length).toBeGreaterThan(1);
    expect(rowChips(container).length).toBeGreaterThan(0);
    for (const step of steps) {
      const header = step.querySelector(".aui-working-step-header")!;
      expect(header.querySelector("[data-chip]")).toBeNull();
      const chips = step.querySelector(":scope > .aui-working-step-chips");
      if (!chips) continue;
      expect(chips).toHaveClass("ml-[26px]", "flex-wrap");
      for (const chip of chips.querySelectorAll("[data-chip]")) {
        expect(chip).toHaveClass("h-[26px]", "type-label");
        expect(chip).not.toHaveStyle({ display: "none" });
      }
    }
    // A click on a row's pills opens its details, as the title does.
    const opens = steps.find(
      (step) =>
        step.querySelector(":scope > .aui-working-step-chips") &&
        !step.querySelector<HTMLButtonElement>(".aui-working-step-header")!
          .disabled,
    )!;
    fireEvent.click(
      opens.querySelector(":scope > .aui-working-step-chips [data-chip]")!,
    );
    expect(opens.querySelector(".aui-working-step-detail")).toBeTruthy();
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
      />,
    );
    expect(
      [...container.querySelectorAll(".aui-working-step")].map(
        (row) => row.textContent,
      ),
    ).toEqual(["evm_get_blockFailed", "evm_get_logsFinished"]);
    expect(
      container.querySelector(".aui-trace-burst > button"),
    ).toHaveTextContent("evm_get_block2 steps");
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
      />,
    );
  const balance = step("Checked", "ETH balance", {
    icon: "glyph:coins",
    chips: [BASE, wallet("rabby", "Rabby")],
  });

  it.each([
    ["sanctum_execute_swap", 2, "glyph:contract-read"],
    ["manifold_place_bet", 2, "glyph:contract-read"],
    ["manifold_create_market", 2, "glyph:contract-read"],
    ["unknown_get_markets", 2, "glyph:search"],
    ["unknown_read", 3, "glyph:coins"],
    ["evm_call", 2, "glyph:contract-read"],
    ["evm_call", 3, "glyph:stage"],
    ["write", 1, "glyph:contract-read"],
    ["save_schedule", 2, "glyph:clock"],
    ["rename_wallet", 3, "glyph:wallet"],
    ["place_order", 3, "glyph:tool"],
    ["run_code", 2, "glyph:search"],
    ["unknown", 3, "glyph:tool"],
    ["get_data", 3, "glyph:stage"],
    ["get_data", 3, "glyph:send"],
    ["get_data", 3, "glyph:clock"],
    ["get_data", 3, "glyph:simulate"],
    ["get_data", 3, "glyph:prepare"],
    ["get_data", 3, "glyph:approve"],
  ] as const)(
    "keeps %s tier %i %s failures during progress and after completion",
    (toolName, tier, icon) => {
      const failure = step("Attempted", "operation", {
        tier,
        icon,
        chips: [status("failed", "Failed")],
        ...problem("Unavailable"),
      });
      const items = buildTraceItems(
        [
          part("1", failure, { toolName }),
          part("2", balance, { toolName: "portfolio_read" }),
        ],
        [],
      );
      const view = render(<WorkingTrace running items={items} />);
      const expectFailure = () => {
        const line = view.container.querySelector(".aui-trace-burst > button")!;
        expect(titleOf(line)).toHaveTextContent("Attempted operation");
        expect(line.querySelector('[data-chip="status"]')).toHaveTextContent(
          "Failed",
        );
      };
      expectFailure();
      view.rerender(
        <WorkingTrace running={false} outcome="complete" items={items} />,
      );
      expectFailure();
    },
  );

  it("keeps signing errors visible even when the answer completes", () => {
    const failure = step("Requested", "signature", {
      icon: "glyph:sign",
      chips: [status("failed", "Failed")],
      ...problem("Wallet unavailable"),
    });
    const { container } = renderParts([part("1", failure), part("2", balance)]);
    expect(
      container.querySelector(".aui-trace-burst > button"),
    ).toHaveTextContent("Requested signature");
  });

  it("keeps a failed simulation ahead of later draft cleanup", () => {
    const failure = step("Simulated", "withdrawal", {
      tier: 1,
      icon: "glyph:simulate",
      chips: [BASE, status("failed", "Failed")],
      ...problem("Not enough ETH"),
    });
    const removed = step("Removed", "2 drafts");
    const { container } = renderParts([part("1", failure), part("2", removed)]);
    const line = lineOf(
      container.querySelector<HTMLElement>(".aui-trace-burst")!,
    );
    expect(titleOf(line)).toHaveTextContent("Simulated withdrawal");
    expect(line).not.toHaveTextContent("Removed 2 drafts");
    fireEvent.click(line);
    expect(container.querySelectorAll(".aui-working-step")).toHaveLength(2);
  });

  it("lets later progress lead while keeping failed reads in the expanded trace", () => {
    const args = { topic: "Read balances", wallet: null };
    const input = {
      toolName: "portfolio_read",
      args,
      argsText: JSON.stringify(args),
    };
    const failed = part(
      "1",
      step("Checked", "portfolio", {
        tier: 3,
        icon: "glyph:coins",
        chips: [status("failed", "Failed")],
      }),
      input,
    );
    const retry = part("2", step("Checked", "retry"), input);
    const view = renderParts([failed, retry]);
    const line = () =>
      view.container.querySelector(".aui-trace-burst > button")!;
    expect(titleOf(line())).toHaveTextContent("Checked retry");
    const other = { topic: "Read another portfolio", wallet: null };
    view.rerender(
      <WorkingTrace
        running={false}
        items={buildTraceItems(
          [failed, { ...retry, args: other, argsText: JSON.stringify(other) }],
          [],
        )}
      />,
    );
    expect(titleOf(line())).toHaveTextContent("Checked retry");
    fireEvent.click(line());
    expect(view.container.querySelector(".aui-trace-burst")).toHaveTextContent(
      "Portfolio read failed",
    );
  });

  it("lets a matching successful retry supersede only its own failure", () => {
    const failed = step("Simulated", "withdrawal", {
      tier: 1,
      icon: "glyph:simulate",
      chips: [BASE, status("failed", "Failed")],
      ...problem("Not enough ETH"),
    });
    const first = part("1", failed, { toolName: "simulate" });
    const retry = part("2", step("Simulated", "retry"), {
      toolName: first.toolName,
      argsText: first.argsText,
      args: first.args,
    });
    const view = renderParts([first, retry]);
    const line = () =>
      view.container.querySelector(".aui-trace-burst > button")!;
    expect(titleOf(line())).toHaveTextContent("Simulated retry");
    expect(
      firstRow(view.container).getByText("Failed", { selector: ".sr-only" }),
    ).toBeTruthy();

    const other = part(
      "3",
      step("Simulated", "other withdrawal", {
        tier: 1,
        icon: "glyph:simulate",
        chips: [status("failed", "Failed")],
      }),
      { toolName: first.toolName },
    );
    view.rerender(
      <WorkingTrace
        running={false}
        items={buildTraceItems([other, first, retry], [])}
      />,
    );
    expect(titleOf(line())).toHaveTextContent("Simulated other withdrawal");
  });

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
      />,
    );
    expect(
      firstRow(view.container).getByText("Checked ETH balance"),
    ).toBeTruthy();
  });

  it("P7: the closed header is the newest step's own row, each new step rolling in", () => {
    vi.useFakeTimers();
    try {
      const found = step("Found", "USDC", {
        icon: "glyph:search",
        chips: [BASE, text("glyph:search", "USDC")],
      });
      const first = [part("1", balance)];
      const view = renderParts(first, true);
      const header = () =>
        view.container.querySelector<HTMLElement>(".aui-trace-burst > button")!;
      expect(titleOf(header())).toHaveTextContent("Checked ETH balance");
      expect(pillsOf(header())).toEqual(["Base", "Rabby"]);
      view.rerender(
        <WorkingTrace
          running
          items={buildTraceItems([...first, part("2", found)], [])}
        />,
      );
      expect(header()).toHaveTextContent("2 steps");
      act(() => vi.advanceTimersByTime(1_000));
      expect(titleOf(header())).toHaveTextContent("Found USDC");
      expect(pillsOf(header())).toEqual(["Base", "USDC"]);
      expect(header()).toHaveTextContent("2 steps");
      expect(header().querySelector("[data-chip]")).toHaveClass("animate-in");
    } finally {
      vi.useRealTimers();
    }
  });

  describe("a passed simulation's moves", () => {
    const staged = status("staged", "Staged");
    const approve = step("Prepared", "USDC approval", {
      tier: 1,
      icon: "glyph:approve",
      chips: [BASE, allowance(BASE, "USDC", "0.1")],
      refs: ["call:1", "eip155:8453:0xusdc"],
      absorb: { kind: "approve", into: ["eip155:8453:0xpool"] },
    });
    const supply = step("Prepared", "Aave USDC supply", {
      tier: 1,
      icon: "glyph:prepare",
      chips: [BASE, amount(BASE, "0.1", "USDC"), staged],
      refs: ["call:2", "eip155:8453:0xpool"],
    });
    const simulation = step("Simulated", "2 transactions", {
      tier: 1,
      icon: "glyph:simulate",
      chips: [BASE, count(2, "transactions")],
    });
    const passed: Display = {
      ...simulation,
      moves: [
        {
          into: ["call:2"],
          chips: [
            amount(BASE, "0.1", "USDC", {
              direction: "out",
              label: "−0.1 USDC",
            }),
            amount(BASE, "0.1", "aBasUSDC", {
              direction: "in",
              label: "+0.1 aBasUSDC",
            }),
          ],
        },
      ],
    };
    const moved = ["−0.1 USDC", "+0.1 aBasUSDC"];
    const prepared = [part("1", approve), part("2", supply)];
    const chipNamed = (root: Element, label: string) =>
      [...root.querySelectorAll("[data-chip]")].find(
        (chip) => chip.textContent === label,
      )!;

    it("pop into the prepare row live and stay; the closed header shows the simulation", () => {
      vi.useFakeTimers();
      try {
        const running = part("3", simulation, {
          result: { status: "working" },
          running: true,
        });
        const view = renderParts([...prepared, running], true);
        act(() => vi.advanceTimersByTime(3_000));
        const burst =
          view.container.querySelector<HTMLElement>(".aui-trace-burst")!;
        fireEvent.click(lineOf(burst));
        view.rerender(
          <WorkingTrace
            running
            items={buildTraceItems([...prepared, part("3", passed)], [])}
          />,
        );
        // The pop survives the beat's next render.
        act(() => vi.advanceTimersByTime(3_000));
        const rows = burst.querySelectorAll(".aui-working-step");
        // An approval is a limit, separate from the simulated movements.
        expect(rows).toHaveLength(3);
        expect(pillsOf(rows[0]!)).toEqual(["Base", "0.1 USDC"]);
        expect(pillsOf(rows[1]!)).toEqual([
          "Base",
          "0.1 USDC",
          ...moved,
          "Staged",
        ]);
        expect(rows[2]).toHaveTextContent("Simulated 2 transactions");
        expect(pillsOf(rows[2]!)).toEqual(["Base", ...moved, "2 transactions"]);
        for (const label of moved)
          expect(chipNamed(rows[1]!, label)).toHaveClass("animate-in");
        expect(chipNamed(rows[1]!, "Staged")).not.toHaveClass("animate-in");
        fireEvent.click(lineOf(burst));
        // The newest row leads, as before simulations folded.
        expect(titleOf(lineOf(burst))).toHaveTextContent(
          "Simulated 2 transactions",
        );
        expect(pillsOf(lineOf(burst))).toEqual(expect.arrayContaining(moved));
      } finally {
        vi.useRealTimers();
      }
    });

    it("are already in place on replay, without animation", () => {
      const view = renderParts([...prepared, part("3", passed)]);
      const burst =
        view.container.querySelector<HTMLElement>(".aui-trace-burst")!;
      fireEvent.click(lineOf(burst));
      const rows = burst.querySelectorAll(".aui-working-step");
      expect(rows).toHaveLength(3);
      expect(pillsOf(rows[2]!)).toEqual(["Base", ...moved, "2 transactions"]);
      for (const label of moved)
        expect(chipNamed(rows[1]!, label)).not.toHaveClass("animate-in");
    });
  });

  it("B6: a member keeps its own chips, and an amount shows once", () => {
    const group = { key: "g:3b8f2a6c1d09e754" };
    const holdings = (name: string, chip: DisplayChip, who = true) =>
      step("Checked", "holdings", {
        icon: "glyph:coins",
        chips: who ? [BASE, chip, wallet("rabby", name)] : [BASE, chip],
        group,
      });
    const { container } = renderParts([
      part("a", holdings("A", count(6, "tokens"))),
      part("b", holdings("Coinbase Wrapped Staked ETH", text("glyph:chart", "2.45%"))),
      part("c", holdings("C", amount(BASE, "5", "USDC"), false)),
    ]);
    fireEvent.click(lineOf(container.querySelector(".aui-trace-burst")!));
    fireEvent.click(firstRow(container).getByText("Checked holdings"));
    const members = container.querySelector<HTMLElement>(
      '[data-testid="trace-group-members"]',
    )!;
    expect(members.children[0]).toHaveTextContent("A6 tokens");
    const rate = within(members).getByText("2.45%");
    expect(rate).toHaveClass("shrink-0");
    expect(rate).not.toHaveClass("truncate");
    expect(members.children[2]).toHaveTextContent("Checked holdings5 USDC");
    expect(members.children[2]!.textContent!.match(/5 USDC/g)).toHaveLength(1);
  });

  it("TD-HOST5: an approve row shows the allowance after the chain, on one line", () => {
    const approve = (chip: DisplayChip) =>
      step("Prepared", "USDC approval", {
        title: "Approve USDC for Aave pool",
        tier: 1,
        icon: "glyph:approve",
        chips: [BASE, chip, contract(BASE, "aomi/aave", "Aave pool", "0xpool")],
      });
    for (const [chip, label] of [
      [allowance(BASE, "USDC"), "all USDC"],
      [allowance(BASE, "USDC", "5"), "5 USDC"],
    ] as const) {
      const { container, unmount } = renderParts([part("a", approve(chip))]);
      const chips = rowChips(container);
      expect(chips.map((node) => node.textContent)).toEqual([
        "Base",
        label,
        "Aave pool",
      ]);
      expect(chips[1]).toHaveClass("whitespace-nowrap");
      unmount();
    }
  });

  it("TD-HOST6: a Solana step with no recorded cluster reads Solana, no cluster, tokens as addresses", () => {
    const mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
    const { container } = renderParts([
      part(
        "a",
        step("Checked", "token balance", {
          icon: "glyph:coins",
          chips: [SOLANA_UNKNOWN, address(SOLANA_UNKNOWN, mint, "EPjF…Dt1v")],
        }),
      ),
    ]);
    const chips = rowChips(container);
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

  it("B9: a failed package row keeps its kind mark and logo chip; the failure is a muted mark", () => {
    const failed = step("Read", "pool", {
      tier: 2,
      icon: "glyph:contract-read",
      chips: [
        BASE,
        contract(BASE, "aomi/morpho", "Morpho", "0xvault"),
        status("failed", "Failed"),
      ],
      ...problem("Rpc unavailable"),
    });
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
        />
      </TraceAttributionContext.Provider>,
    );
    const chip = container.querySelector('[data-chip="contract"]')!;
    expect(chip.querySelector('[data-testid="morpho-mark"]')).not.toBeNull();
    expect(container.querySelector('[data-status="failed"]')).toHaveClass(
      "text-aomi-muted",
    );
  });

  it.each([
    [3, "web_fetch", "glyph:globe"],
    [3, "evm_call", "glyph:contract-read"],
  ] as const)(
    "keeps a recovered tier %i read and its reason in details only",
    (tier, toolName, icon) => {
      const failed = step("Checked", "Aave reserve", {
        tier,
        icon,
        chips: [BASE, status("failed", "Failed")],
        details: [
          { label: "Function", value: "getReserveData" },
          { label: "Reason", value: "eth_call execution failed" },
        ],
        ...problem("Failed"),
      });
      const { container } = render(
        <WorkingTrace
          running={false}
          outcome="complete"
          items={buildTraceItems(
            [part("1", failed, { toolName, result: { success: false } })],
            [],
          )}
        />,
      );
      const line = container.querySelector(".aui-trace-burst > button")!;
      expect(line).not.toHaveTextContent(/failed/i);
      expect(line).toHaveTextContent("Research details");
      fireEvent.click(line);
      expect(container.querySelector('[data-chip="status"]')).toHaveTextContent(
        "Failed",
      );
      fireEvent.click(container.querySelector(".aui-working-step-header")!);
      expect(
        container.querySelector('[data-testid="trace-details"]'),
      ).toHaveTextContent("Reasoneth_call execution failed");
      expect(container.querySelector("pre")).toBeNull();
    },
  );
});
