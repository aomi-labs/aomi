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
  token,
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
    expect(group.queryByText("9 calls")).toBeNull();
    expect(
      group.getByText("Checked USDT balance").closest("button"),
    ).toHaveAccessibleName("Checked USDT balance, 9 calls, Done");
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

  it("shows a missing quote without blaming a skipped sibling or claiming that another route recovered it", () => {
    const failure = (
      id: string,
      code: string,
      icon: Display["icon"],
      title: string,
    ) =>
      part(
        id,
        step("Checked", title, {
          tier: 2,
          icon,
          chips: [
            BASE,
            text("package:aomi/router", "Router"),
            status("failed", "Failed"),
          ],
          ...problem("Tool call failed"),
        }),
        {
          result: {
            error: {
              code,
              message: "step_staging_failed is only a message here",
            },
          },
        },
      );
    const first = failure(
      "one",
      "tool_call_failed",
      "glyph:quote",
      "first exchange",
    );
    const skipped = failure(
      "two",
      "step_staging_failed",
      "glyph:coins",
      "allowance",
    );
    const other = part("third", step("Quoted", "second exchange"));
    const { container } = renderParts([first, skipped, other]);
    const line = container.querySelector(".aui-trace-burst > button")!;
    expect(titleOf(line)).toHaveTextContent("Router quote unavailable");
    fireEvent.click(line);
    const rows = container.querySelectorAll(".aui-working-step-header");
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent("Skipped");
    expect(rows[2]).toHaveTextContent("Quoted second exchange");
    fireEvent.click(rows[1]!);
    expect(container).toHaveTextContent("An earlier step failed");
    expect(container).not.toHaveTextContent("step_staging_failed");
  });

  it("keeps a skipped repayment visible when its cause recovers or disappears", () => {
    const blocked = part(
      "b",
      step("Prepared", "repayment", {
        tier: 1,
        icon: "glyph:prepare",
        chips: [BASE, status("failed", "Failed")],
      }),
      {
        toolName: "evm_stage_tx",
        result: { error: { code: "step_staging_failed" } },
      },
    );
    const first = part(
      "a",
      step("Simulated", "swap", {
        icon: "glyph:simulate",
        tier: 1,
        chips: [BASE, status("failed", "Failed")],
      }),
      { toolName: "evm_simulate" },
    );
    const retry = part(
      "r",
      step("Simulated", "retry", { tier: 1, icon: "glyph:simulate" }),
      { toolName: first.toolName, argsText: first.argsText, args: first.args },
    );
    const invalid = part(
      "c",
      step("Checked", "code", {
        tier: 1,
        icon: "glyph:code",
        chips: [status("failed", "Failed")],
      }),
      { toolName: "run_code", result: { error: { code: "invalid_program" } } },
    );
    for (const original of [first, invalid]) {
      const ui = renderParts([original, blocked, retry]);
      const line = ui.container.querySelector(".aui-trace-burst > button")!;
      expect(titleOf(line)).toHaveTextContent("repayment");
      expect(line.querySelector('[data-chip="status"]')).toHaveTextContent(
        "Skipped",
      );
      expect(line).not.toHaveTextContent("Simulated retry");
      ui.unmount();
    }
  });

  it("does not mistake an upstream message for a skipped action", () => {
    const action = part(
      "act",
      step("Prepared", "repayment", {
        tier: 1,
        icon: "glyph:prepare",
        chips: [BASE, status("failed", "Failed")],
      }),
      {
        result: {
          error: { code: "tool_call_failed", message: "step_staging_failed" },
        },
      },
    );
    const { container } = renderParts([action, part("read", balance)]);
    const line = container.querySelector(".aui-trace-burst > button")!;
    expect(titleOf(line)).toHaveTextContent("Prepared repayment");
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
    const args = { topic: "Read balances", wallet: null, view: "positions" };
    const input = {
      toolName: "portfolio_read",
      args,
      argsText: JSON.stringify(args),
    };
    const failed = part(
      "1",
      step("Checked", "portfolio", {
        tier: 3,
        chips: [status("failed", "Failed")],
      }),
      input,
    );
    const renamed = { ...args, topic: "Inspect positions" };
    const retry = part("2", step("Checked", "retry"), {
      ...input,
      args: renamed,
      argsText: JSON.stringify(renamed),
    });
    const view = renderParts([failed, retry]);
    const line = () =>
      view.container.querySelector(".aui-trace-burst > button")!;
    expect(titleOf(line())).toHaveTextContent("Checked retry");
    expect(line()).not.toHaveTextContent("read failed");
    const other = {
      topic: "Read another portfolio",
      wallet: "0xabc",
      view: "positions",
    };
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
    expect(line()).toHaveTextContent("2 steps");
    expect(line()).not.toHaveTextContent("read failed");
    fireEvent.click(line());
    expect(view.container.querySelector(".aui-trace-burst")).toHaveTextContent(
      "Portfolio read failed",
    );
  });

  it("keeps an unresolved action ahead of a more recent failed read", () => {
    const action = step("Simulated", "swap", {
      tier: 1,
      icon: "glyph:simulate",
      chips: [status("failed", "Failed")],
    });
    const read = step("Checked", "price", {
      tier: 3,
      chips: [status("failed", "Failed")],
    });
    const { container } = renderParts([
      part("1", action),
      part("2", read, { toolName: "evm_call" }),
    ]);
    const line = lineOf(
      container.querySelector<HTMLElement>(".aui-trace-burst")!,
    );
    expect(titleOf(line)).toHaveTextContent("Simulated swap");
    expect(line.querySelector('[data-flip="count"]')?.textContent).toBe(
      "2 steps",
    );
  });

  it.each(["save_schedule", "save_workflow", "custom_action"])(
    "keeps a failed %s ahead of a successful lookup regardless of tier",
    (toolName) => {
      const action = step("Saved", "alert", {
        tier: 3,
        chips: [status("failed", "Failed")],
      });
      const { container } = renderParts([
        part("1", action, { toolName }),
        part("2", balance),
      ]);
      const line = lineOf(
        container.querySelector<HTMLElement>(".aui-trace-burst")!,
      );
      expect(titleOf(line)).toHaveTextContent("Saved alert");
      expect(line).not.toHaveTextContent("read failed");
    },
  );

  it("leaves additional failures on their own steps without a running tally", () => {
    const failure = step("Checked", "pool", {
      chips: [status("failed", "Failed")],
    });
    const read = part("a", failure, { toolName: "evm_call" });
    const { container } = renderParts([
      part("b", failure),
      read,
      part("c", failure),
    ]);
    const line = lineOf(
      container.querySelector<HTMLElement>(".aui-trace-burst")!,
    );
    expect(line.querySelector('[data-flip="count"]')?.textContent).toBe(
      "3 steps",
    );
    expect(line).not.toHaveTextContent("reads failed");
  });

  it("resolves only the matching package read, retaining its failed row", () => {
    const provider = text("package:vendor/router", "Router");
    const failed = step("Checked", "first route", {
      tier: 2,
      chips: [BASE, provider, status("failed", "Failed")],
    });
    const success = step("Checked", "second route", {
      tier: 2,
      group: { key: "g:read" },
      chips: [BASE, provider],
    });
    const call = (id: string, display: Display, changes = {}) => {
      const args = {
        wallet_id: "w_1",
        filter: { topic: "pool" },
        amount: "12",
        topic: id,
        ...changes,
      };
      return part(id, display, {
        toolName: "vendor_route",
        args,
        argsText: JSON.stringify(args),
      });
    };
    const first = call("a", failed);
    const retry = call("b", success);
    const view = renderParts([first, retry, call("c", success)]);
    const line = () =>
      view.container.querySelector(".aui-trace-burst > button")!;
    expect(titleOf(line())).toHaveTextContent("Checked second route");
    fireEvent.click(line());
    expect(view.container.querySelector(".aui-working-step")).toHaveTextContent(
      "Checked first route",
    );
    fireEvent.click(line());

    const sameName = text("package:other/router", "Router");
    const renamed = { ...success, chips: [BASE, sameName] };
    const noWallet = { wallet_id: null };
    const otherChain = { ...success, chips: [provider] };
    const otherOwner = {
      ...success,
      chips: [BASE, provider, wallet("x", "B")],
    };
    const write: Display = { ...failed, tier: 1, icon: "glyph:prepare" };
    for (const pair of [
      [first, call("b", renamed)],
      [first, call("b", otherChain)],
      [first, call("b", otherOwner)],
      [first, call("b", { ...success, group: undefined })],
      [first, call("b", { ...success, tier: 1 })],
      [first, call("b", success, { wallet_id: "w_2" })],
      [first, call("b", success, { amount: "13" })],
      [first, call("b", success, { filter: { topic: "market" } })],
      [first, { ...retry, toolName: "other_route" }],
      [first, { ...retry, argsText: "{" }],
      [call("a", failed, noWallet), call("b", success, noWallet)],
      [call("a", write), call("b", success, { topic: "a" })],
    ]) {
      view.rerender(
        <WorkingTrace running={false} items={buildTraceItems(pair, [])} />,
      );
      expect(titleOf(line())).toHaveTextContent("Checked first route");
    }
  });

  it("recovers an exact walletless market lookup or bound draft only within its scope", () => {
    const owner = wallet("ledger", "Trading", "WalletA");
    const venue = text("package:vendor/venue", "Venue");
    const draft: Display = step("Prepared", "order", {
      icon: "glyph:prepare",
      tier: 1,
      chips: [BASE, venue, owner],
    });
    const market = step("Checked", "market", {
      icon: "glyph:price",
      tier: 2,
      chips: [BASE, venue],
      group: { key: "g:market" },
    });
    const order = { wallet_id: "w_1", size: "1", topic: "Prepare order" };
    const quote = { asset: "EUR", topic: "Market data" };
    const check = (
      first: Display,
      later: Display,
      input: typeof quote | typeof order,
      recovered: boolean,
      retry = input,
    ) => {
      const call = (id: string, shown: Display, args: typeof input) =>
        part(id, shown, {
          toolName: "vendor_operation",
          args,
          argsText: JSON.stringify(args),
        });
      const failure: Display = {
        ...first,
        group: undefined,
        title: { ...first.title, done: "Failed first call" },
        chips: [...first.chips, status("failed", "Failed")],
      };
      const view = renderParts([
        call("first", failure, input),
        call("next", later, retry),
      ]);
      const line = view.container.querySelector(".aui-trace-burst > button")!;
      expect(titleOf(line)).toHaveTextContent(
        recovered ? later.title.done : "Failed first call",
      );
      view.unmount();
    };
    const note = text("glyph:search", "not found");
    const miss: Display = {
      ...market,
      title: {
        source: "host",
        running: "Checking results",
        done: "Checked results",
      },
      group: undefined,
      chips: [BASE, venue, note],
      result: { kind: "answer", chip: note },
    };
    check(market, miss, quote, true);
    check(market, miss, quote, false, { ...quote, asset: "GBP" });
    check(draft, miss, order, false);
    check({ ...draft, icon: "glyph:send" }, miss, order, false);
    check({ ...draft, icon: "glyph:sign" }, miss, order, false);
    const rejected: Display[] = [
      { ...miss, result: undefined },
      { ...miss, group: { key: "unproven" } },
      { ...miss, title: { ...miss.title, source: "model" } },
      { ...miss, title: { ...miss.title, source: "package" } },
      { ...miss, title: { ...miss.title, running: "Checking price" } },
      { ...miss, title: { ...miss.title, done: "Found price" } },
      { ...miss, chips: [BASE, venue] },
      { ...miss, chips: [BASE, venue, note, text("glyph:warning", "Partial")] },
      { ...miss, chips: [SOLANA_UNKNOWN, venue, note] },
      { ...miss, chips: [BASE, text("package:other/venue", "Venue"), note] },
      {
        ...miss,
        result: { kind: "answer", chip: text("glyph:tool", "not found") },
      },
      { ...miss, result: undefined, chips: [BASE, venue] },
    ];
    for (const later of rejected) check(market, later, quote, false);
    check(market, market, quote, true);
    check({ ...market, chips: [venue] }, market, quote, true);
    check(market, { ...market, chips: [SOLANA_UNKNOWN, venue] }, quote, false);
    check(
      market,
      { ...market, chips: [{ ...BASE, to: "eip155:1" }, venue] },
      quote,
      false,
    );
    check(market, market, quote, false, { ...quote, topic: "Another market" });
    check(draft, { ...draft, chips: [venue, owner] }, order, false);
    check(draft, draft, order, true);
    check(draft, market, order, false);
    check(draft, draft, order, false, { ...order, size: "2" });
    check(draft, draft, order, false, { ...order, wallet_id: "w_2" });
    check(
      draft,
      { ...draft, chips: [BASE, venue, { ...owner, address: "WalletB" }] },
      order,
      false,
    );
    check(
      draft,
      { ...draft, chips: [BASE, text("package:other/venue", "Venue"), owner] },
      order,
      false,
    );
    for (const icon of ["glyph:sign", "glyph:send", "glyph:tool"] as const) {
      const action = { ...draft, icon };
      check(action, action, order, false);
    }
  });

  it("accepts scope learned from a portfolio result but never conflicting scope", () => {
    const owner = wallet("ledger", "Trading", "WalletA");
    const warning = text("glyph:warning", "Incomplete data");
    const check = (
      first: DisplayChip[],
      second: DisplayChip[],
      recovered: boolean,
      wallet: string | null = null,
    ) => {
      const args = { view: "positions", wallet };
      const call = (id: string, chips: DisplayChip[]) =>
        part(
          id,
          step("Checked", id, { tier: 3, chips, quiet: id === "after" }),
          {
            toolName: "portfolio_read",
            args,
            argsText: JSON.stringify(args),
          },
        );
      const { container, unmount } = renderParts([
        call("before", [...first, status("failed", "Failed")]),
        call("after", second),
      ]);
      const line = lineOf(container.querySelector(".aui-trace-burst")!);
      expect(titleOf(line)).toHaveTextContent(
        recovered ? "Checked after" : "Portfolio read failed",
      );
      expect(line).not.toHaveTextContent("1 read failed");
      unmount();
    };
    check([], [owner], true);
    check([], [BASE, text("package:vendor/pool", "Pool")], false);
    check([], [owner, warning], false);
    check([], [owner], false, "WalletB");
    check([BASE], [SOLANA_UNKNOWN], false);
    check([owner], [{ ...owner, address: "walletA" }], false);
    check([owner], [], false);
  });

  it("keeps mapped attempts on their own steps without adding failure counts", () => {
    const mapped = (id: string, ok: boolean, codeCallId: string) =>
      part(id, step("Read", id, { chips: [], tier: 3 }), {
        codeCallId,
        toolName: "evm_call",
        args: {},
        argsText: "{}",
        result: ok ? null : { is_error: true },
      });
    const parent = (id: string, ok: boolean) =>
      part(id, step("Ran", "code", { icon: "glyph:code", chips: [] }), {
        toolName: "run_code",
        result: ok ? {} : { error: { code: "program_tool_failed" } },
      });
    const view = renderParts([
      mapped("first", false, "old"),
      parent("old", false),
      mapped("second", true, "new"),
      parent("new", true),
    ]);
    const line = () =>
      lineOf(view.container.querySelector(".aui-trace-burst")!);
    expect(line()).toHaveTextContent("2 steps");
    expect(titleOf(line())).toHaveTextContent("Read second");
    for (const failed of [1, 2]) {
      const parts = [
        mapped("one", false, "map"),
        mapped("two", failed === 1, "map"),
        mapped("three", true, "map"),
        parent("map", true),
      ];
      view.rerender(
        <WorkingTrace running={false} items={buildTraceItems(parts, [])} />,
      );
      expect(line()).toHaveTextContent("3 steps");
      expect(line()).not.toHaveTextContent("failed attempt");
      expect(view.container.querySelectorAll(".aui-working-step")).toHaveLength(
        3,
      );
      expect(line()).not.toHaveTextContent("read failed");
    }
  });

  it("keeps Working and the price row stable through rejected drafts and a failed save", () => {
    const price = part("price", step("Checked", "SOL price"));
    const rejected = (id: string) =>
      part(
        id,
        step("Code", "failed", {
          icon: "glyph:code",
          chips: [status("failed", "Code check failed")],
        }),
        {
          toolName: "run_code",
          result: { error: { code: "invalid_program", phase: "draft" } },
        },
      );
    const check = part("check", step("Checked", "threshold"), {
      toolName: "run_code",
    });
    const save = part(
      "save",
      step("Alert", "not saved", {
        chips: [status("failed", "Failed")],
        tier: 1,
      }),
      { toolName: "save_workflow", result: { error: { code: "save_failed" } } },
    );
    const ui = renderParts([price], true);
    const first = ui.container.querySelector(".aui-working-step");
    expect(first).toHaveTextContent("Checked SOL price");
    const drafts = [price, rejected("one"), rejected("two")];
    for (const prefix of [
      [price, { ...rejected("one"), running: true, result: undefined }],
      drafts.slice(0, 2),
      drafts,
      [...drafts, check],
      [...drafts, check, save],
    ]) {
      ui.rerender(<WorkingTrace running items={buildTraceItems(prefix, [])} />);
      expect(ui.container).toHaveTextContent("Working");
      expect(ui.container.querySelector(".aui-working-step")).toBe(first);
      expect(ui.container).not.toHaveTextContent(
        /Code failed|Code check failed|Running code/,
      );
    }
    expect(ui.container).toHaveTextContent("Alert not saved");
    expect(ui.container.querySelectorAll(".aui-working-step")).toHaveLength(3);
  });

  it("leads with the failed inner simulation and keeps the discard", () => {
    const failed = part(
      "child",
      step("Simulated", "swap", {
        icon: "glyph:simulate",
        tier: 1,
        chips: [status("failed", "Failed")],
      }),
      {
        codeCallId: "code",
        toolName: "evm_simulate",
        result: { is_error: true },
      },
    );
    const parent = part(
      "code",
      step("Code", "failed", {
        icon: "glyph:code",
        chips: [status("failed", "Drafts discarded")],
      }),
      {
        toolName: "run_code",
        result: {
          error: { code: "program_tool_failed" },
          step_discarded: [{ ids: [1] }],
        },
      },
    );
    const { container } = renderParts([failed, parent, part("read", balance)]);
    const line = lineOf(container.querySelector(".aui-trace-burst")!);
    expect(titleOf(line)).toHaveTextContent("Simulated swap");
    expect(container).toHaveTextContent("Drafts discarded");
  });

  it("keeps a program runtime failure when a later program succeeds", () => {
    const first = part(
      "first",
      step("Code", "failed", { icon: "glyph:code", chips: [] }),
      {
        toolName: "run_code",
        result: { error: { code: "program_check_failed" } },
      },
    );
    const second = part("next", step("Ran", "code"), { toolName: "run_code" });
    const { container } = renderParts([first, second]);
    const line = lineOf(container.querySelector(".aui-trace-burst")!);
    expect(titleOf(line)).toHaveTextContent("Code failed");
    expect(line).toHaveTextContent("2 steps");
  });

  it("clears a failed read after an exact quiet retry and keeps other failures", () => {
    const read = step("Checked", "price", {
      tier: 3,
      chips: [status("failed", "Failed")],
    });
    const first = part("a", read, { toolName: "evm_call" });
    const retry = part("b", step("Checked", "price", { quiet: true }), {
      toolName: first.toolName,
      args: first.args,
      argsText: first.argsText,
    });
    const { container } = renderParts([
      first,
      part("c", read, { toolName: "evm_call" }),
      retry,
      part("d", balance),
    ]);
    const line = lineOf(
      container.querySelector<HTMLElement>(".aui-trace-burst")!,
    );
    expect(titleOf(line)).toHaveTextContent("Checked ETH balance");
    expect(line).toHaveTextContent("4 steps");
    expect(line).not.toHaveTextContent("read failed");
  });

  it("lets a matching successful retry supersede only its own failure", () => {
    const failed = step("Simulated", "withdrawal", {
      tier: 1,
      icon: "glyph:simulate",
      chips: [BASE, status("failed", "Failed")],
      ...problem("Not enough ETH"),
    });
    const first = part("1", failed, { toolName: "evm_simulate" });
    const retry = part(
      "2",
      step("Simulated", "retry", { tier: 1, icon: "glyph:simulate" }),
      { toolName: first.toolName, argsText: first.argsText, args: first.args },
    );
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

  function openGroup(displays: Display[], toolName = "evm_call") {
    const { container } = renderParts(
      displays.map((display, i) => part(String(i), display, { toolName })),
    );
    const header = container.querySelector(".aui-working-trace-header");
    if (header?.getAttribute("aria-expanded") === "false")
      fireEvent.click(header);
    const line = lineOf(container.querySelector(".aui-trace-burst")!);
    fireEvent.click(line);
    const group = container.querySelector<HTMLElement>("[data-group-size]")!;
    expect(group.dataset.groupSize).toBe(String(displays.length));
    fireEvent.click(group);
    const members = container.querySelector<HTMLElement>(
      '[data-testid="trace-group-members"]',
    )!;
    const buttons = [...members.querySelectorAll(":scope > div > button")];
    expect(buttons).toHaveLength(displays.length);
    return { container, line, members, buttons };
  }

  const grouped = (
    details: Display["details"],
    chips: DisplayChip[] = [BASE],
  ) =>
    step("Checked", "reserve", {
      icon: "glyph:contract-read",
      group: { key: "shared" },
      tier: 3,
      chips,
      details,
    });

  it("keeps the original call label and the typed subject in its own detail", () => {
    const { buttons, members } = openGroup(
      ["USDC", "EUR"].map((symbol) =>
        grouped([
          { label: "Function", value: "readReserve(address)" },
          { label: "Also", chip: token(BASE, symbol, "0x" + symbol) },
        ]),
      ),
    );
    expect(buttons[1]).toHaveAccessibleName("Checked reserve");
    fireEvent.click(buttons[1]!);
    expect(buttons[0]).toHaveAttribute("aria-expanded", "false");
    expect(
      members.querySelector('[data-testid="trace-details"]'),
    ).toHaveTextContent("EUR");
    expect(members.querySelector("pre")).toBeNull();
  });

  it("does not turn a returned address into the contract being read", () => {
    const { buttons, members } = openGroup(
      ["0xabc", "0xdef"].map((value) =>
        grouped([
          { label: "Function", value: "owner()" },
          { label: "Owner", chip: address(BASE, value, value) },
        ]),
      ),
    );
    expect(buttons[0]).toHaveAccessibleName("Checked reserve");
    expect(buttons[1]).toHaveAccessibleName("Checked reserve");
    fireEvent.click(buttons[0]!);
    expect(members).toHaveTextContent("Owner0xabc");
  });

  it("keeps a partial member's warning on the group and never totals its balances", () => {
    const warning = text("glyph:warning", "No matches · data incomplete");
    const balance = (who: string, value: string, partial = false) =>
      grouped(
        [],
        [
          BASE,
          wallet("ledger", who),
          amount(BASE, value, "USDC"),
          ...(partial ? [warning] : []),
        ],
      );
    const first = balance("One", "1");
    const second = balance("Two", "2", true);
    const { container } = renderParts([
      part("first", first, { toolName: "portfolio_read" }),
      part("second", second, { toolName: "portfolio_read" }),
    ]);
    const line = lineOf(container.querySelector(".aui-trace-burst")!);
    expect(pillsOf(line)).toContain("Incomplete data");
    expect(line).not.toHaveTextContent("No matches");
    expect(line).not.toHaveTextContent("3 USDC");
    fireEvent.click(line);
    const group = container.querySelector<HTMLElement>("[data-group-size]")!;
    expect(group.parentElement).toHaveTextContent("Incomplete data");
    expect(group.parentElement).not.toHaveTextContent("3 USDC");
    fireEvent.click(group);
    const members = container.querySelector(
      '[data-testid="trace-group-members"]',
    )!;
    expect(members.children[0]).not.toHaveTextContent("incomplete");
    expect(members.children[1]).toHaveTextContent(
      "No matches · data incomplete",
    );
    expect(members.children[1]!.querySelector("button")).toHaveAccessibleName(
      "Two, 2 USDC, No matches · data incomplete",
    );
  });

  it("keeps historical misses apart and shows the search fields in the detail", () => {
    const lookup = (protocol: string) =>
      part(protocol, grouped([{ label: "Result", value: "not found" }]), {
        toolName: "evm_get_contract",
        args: { protocol },
        result: { found: false, count: 0, contracts: [] },
      });
    const { container } = renderParts([lookup("Alpha"), lookup("Beta")]);
    fireEvent.click(lineOf(container.querySelector(".aui-trace-burst")!));
    expect(container.querySelector("[data-group-size]")).toBeNull();
    const rows = container.querySelectorAll<HTMLElement>(".aui-working-step");
    expect(rows).toHaveLength(2);
    for (const [index, name] of ["Alpha", "Beta"].entries()) {
      const row = rows[index]!;
      expect(row).toHaveTextContent("Searched contracts");
      fireEvent.click(row.querySelector(".aui-working-step-header")!);
      expect(row).toHaveTextContent(`Protocol${name}`);
    }
  });

  it("names the group warning even when the visible count is on the burst", () => {
    const warning = text("glyph:warning", "Incomplete data");
    const pair = [
      part("one", grouped([], [BASE, warning])),
      part("two", grouped([])),
    ];
    for (const withSibling of [false, true]) {
      const { container, unmount } = renderParts(
        withSibling ? [...pair, part("other", balance)] : pair,
      );
      fireEvent.click(lineOf(container.querySelector(".aui-trace-burst")!));
      const group = container.querySelector("[data-group-size]");
      expect(group).toHaveAccessibleName(
        "Checked reserve, 2 calls, Incomplete data, Done",
      );
      expect(container.querySelector("[data-group-count]")).toBeNull();
      unmount();
    }
  });

  it("keeps decoded methods and returns in the original call detail", () => {
    const { buttons } = openGroup(
      ["convertToAssets", "previewRedeem"].map((method) =>
        grouped([
          { label: "Function", value: `${method}(uint256)` },
          { label: "Result", value: "319999999" },
        ]),
      ),
    );
    for (const button of buttons)
      expect(button).toHaveAccessibleName("Checked reserve");
    fireEvent.click(buttons[1]!);
    expect(buttons[1]?.parentElement).toHaveTextContent(
      "previewRedeem(uint256)",
    );
    expect(buttons[0]?.parentElement).not.toHaveTextContent("convertToAssets");
  });

  it("keeps per-call result counts and untyped values out of the parent", () => {
    const { buttons, container, members } = openGroup(
      ["foo", "bar"].map((name) =>
        grouped(
          [
            { label: "Function", value: `${name}(uint256)` },
            { label: "Amount", value: "40000000" },
          ],
          [BASE, { kind: "count", n: 1, of: "results", label: "1 result" }],
        ),
      ),
      "other_tool",
    );
    expect(
      container.querySelector(".aui-working-step-chips"),
    ).not.toHaveTextContent("1 result");
    expect(buttons[0]).toHaveAccessibleName("Checked reserve, 1 result");
    expect(buttons[1]).toHaveAccessibleName("Checked reserve, 1 result");
    expect(members).not.toHaveTextContent("40000000");
    fireEvent.click(buttons[0]!);
    expect(members).toHaveTextContent("40000000");
  });

  it("keeps quotes short and separate even when their full values differ", () => {
    const { buttons, container } = openGroup(
      ["24.996106", "24.996107"].map((whole, i) =>
        grouped(
          [],
          [
            BASE,
            text("glyph:search", `Route ${i + 1}`),
            amount(BASE, "25", "USDC"),
            amount(BASE, "25", "DAI", {
              basis: "quoted",
              whole,
              label: "≈ 25 DAI",
            }),
          ],
        ),
      ),
      "swap_quote",
    );
    expect(pillsOf(container)).not.toContain("50 USDC");
    expect(buttons[0]).toHaveAccessibleName("Route 1, 25 USDC, ≈ 25 DAI");
    expect(buttons[1]).toHaveAccessibleName("Route 2, 25 USDC, ≈ 25 DAI");
    for (const button of buttons) {
      const amounts = button.querySelectorAll('[data-member-chip="amount"]');
      expect(amounts).toHaveLength(2);
      expect(button.textContent).not.toContain("24.99610");
      expect(amounts[1]?.getAttribute("title")).toContain(
        button === buttons[0] ? "24.996106" : "24.996107",
      );
    }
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
      part("b", holdings("B", count(2, "tokens"))),
      part("c", holdings("C", amount(BASE, "5", "USDC"), false)),
    ]);
    fireEvent.click(lineOf(container.querySelector(".aui-trace-burst")!));
    fireEvent.click(firstRow(container).getByText("Checked holdings"));
    const members = container.querySelector(
      '[data-testid="trace-group-members"]',
    )!;
    expect(members.children[0]).toHaveTextContent("A6 tokens");
    // The unnamed member keeps its own title, with the amount only once.
    expect(members.children[2]!.querySelector("button")).toHaveAccessibleName(
      "Checked holdings, 5 USDC",
    );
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

  it("keeps successfully retrieved pages in the failed producer's disclosure", () => {
    const failed = step("Checked", "pool", {
      tier: 2,
      chips: [BASE, status("failed", "Failed")],
      ...problem("Chain read failed"),
    });
    const output = "Failed reserve data";
    const { container } = renderParts([
      part("producer", failed, {
        toolName: "vendor_pool",
        result: { error: { code: "chain_read_failed" } },
      }),
      part("page", step("Read", "result"), {
        toolName: "read_tool_output",
        args: { id: "t1", offset: 0 },
        result: {
          id: "t1",
          source_call_id: "producer",
          slice: output,
          eof: true,
          offset: 0,
          total_chars: output.length,
        },
      }),
    ]);
    const row = container.querySelector(".aui-working-step-header")!;
    expect(container.querySelectorAll(".aui-working-step-header")).toHaveLength(
      1,
    );
    expect(container).not.toHaveTextContent(output);
    fireEvent.click(row);
    expect(container).toHaveTextContent("Chain read failed");
    expect(container).toHaveTextContent(output);
  });

  it("does not suppress the only diagnostic when an old host sent a generic failure", () => {
    const failed = step("Read", "pool", {
      tier: 2,
      chips: [status("failed", "Failed")],
      ...problem("Tool call failed"),
    });
    const { container } = renderParts([
      part("failed", failed, {
        toolName: "vendor_pool",
        result: {
          error: {
            code: "tool_call_failed",
            message: "[upstream_status] service unavailable",
          },
        },
      }),
    ]);
    expect(container).not.toHaveTextContent("service unavailable");
    fireEvent.click(container.querySelector(".aui-working-step-header")!);
    expect(container).toHaveTextContent("service unavailable");
  });

  it("prioritizes the output and the warning when a quoted input also varies", () => {
    const { buttons } = openGroup(
      ["1", "2"].map((n) =>
        grouped(
          [],
          [
            BASE,
            wallet("rabby", "Wallet " + n),
            amount(BASE, n, "USDC"),
            amount(BASE, n, "DAI", {
              basis: "quoted",
              whole: n,
              label: "≈ " + n + " DAI",
            }),
            text("glyph:warning", "Data incomplete"),
          ],
        ),
      ),
      "swap_quote",
    );
    expect(buttons[0]).toHaveAccessibleName(
      "Wallet 1, ≈ 1 DAI, Data incomplete",
    );
    expect(buttons[1]).toHaveAccessibleName(
      "Wallet 2, ≈ 2 DAI, Data incomplete",
    );
  });

  it("explains a failed step without repeating visible result text", () => {
    const time = text("glyph:clock", "Dec 25, 18:00 UTC");
    const failed = step("Couldn’t save", "schedule", {
      icon: "glyph:clock",
      chips: [time, status("failed", "Failed")],
      details: [
        { label: "Result", chip: { ...time } },
        { label: "Result", chip: text("glyph:location", time.label) },
        { label: "Destination", chip: { ...time } },
      ],
      ...problem("Unavailable"),
    });
    const { container } = renderParts([
      part("1", failed, { toolName: "save_schedule" }),
    ]);
    fireEvent.click(container.querySelector(".aui-working-step-header")!);
    const details = container.querySelector('[data-testid="trace-details"]')!;
    expect(within(details as HTMLElement).getAllByText("Result")).toHaveLength(
      1,
    );
    expect(details).toHaveTextContent("Destination");
    expect(details).toHaveTextContent("ReasonUnavailable");
    expect(container.querySelector("pre")).toBeNull();
  });

  it.each(["Failed", "Unavailable"])(
    "keeps decoded details instead of raw arguments when the reason is %s",
    (why) => {
      const hour = text("glyph:clock", "Friday at 9");
      const failed = step("Couldn’t save", "schedule", {
        icon: "glyph:clock",
        chips: [hour, status("failed", "Failed")],
        details: [{ label: "Result", chip: { ...hour } }],
        ...problem(why),
      });
      const { container } = renderParts([
        part("1", failed, {
          toolName: "save_schedule",
          argsText: "internal arguments",
          result: { error: "internal response" },
        }),
      ]);
      fireEvent.click(container.querySelector(".aui-working-step-header")!);
      const details = container.querySelector('[data-testid="trace-details"]');
      expect(details).toHaveTextContent(
        why === "Failed" ? "ResultFriday at 9" : "ReasonUnavailable",
      );
      expect(container.querySelector("pre")).toBeNull();
      expect(container).not.toHaveTextContent(/internal/);
      if (why !== "Failed") expect(details).not.toHaveTextContent("Friday");
    },
  );

  it("uses the host reason instead of dumping failed arguments and restaging instructions", () => {
    const failed = step("Quoted", "swap", {
      tier: 2,
      icon: "glyph:quote",
      chips: [BASE, status("failed", "Failed")],
      ...problem("Upstream unavailable"),
    });
    const { container } = renderParts([
      part("1", failed, {
        toolName: "vendor_quote",
        argsText: JSON.stringify({ wallet_id: "private identifier" }),
        result: {
          error: { code: "upstream_unavailable" },
          step: "internal retry instructions",
        },
      }),
    ]);
    fireEvent.click(container.querySelector(".aui-working-step-header")!);
    expect(
      container.querySelector('[data-testid="trace-details"]'),
    ).toHaveTextContent("ReasonUpstream unavailable");
    expect(container.querySelector("pre")).toBeNull();
    expect(container).not.toHaveTextContent(
      /private identifier|internal retry instructions/,
    );
  });

  it("G10 D2: a failed read shows its Failed pill and opens to its reason, not its raw result", () => {
    const failed = step("Checked", "Aave reserve", {
      icon: "glyph:contract-read",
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
          [part("1", failed, { result: { success: false } })],
          [],
        )}
      />,
    );
    expect(container.querySelector('[data-chip="status"]')).toHaveTextContent(
      "Failed",
    );
    fireEvent.click(container.querySelector(".aui-working-step-header")!);
    expect(
      container.querySelector('[data-testid="trace-details"]'),
    ).toHaveTextContent("Reasoneth_call execution failed");
    expect(container.querySelector("pre")).toBeNull();
  });
});
