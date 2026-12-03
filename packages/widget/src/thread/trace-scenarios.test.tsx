import { fireEvent, render, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { buildTraceItems } from "@aomi-labs/client/trace";

import { ClockIcon } from "@/icons/ui-icons";
import { hasIcon } from "@/test/icon-glyph";
import { TraceAttributionContext } from "./trace-attribution";
import { SCENARIOS, scenarioParts, type Scenario } from "@/test/trace-fixtures";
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

/** A burst's folding line, if it has one (a one-step burst has none). */
const lineOf = (burst: HTMLElement) =>
  burst.querySelector<HTMLButtonElement>(":scope > button[aria-expanded]");

describe("the playground scenarios, rendered from display", () => {
  for (const scenario of SCENARIOS) {
    it(scenario.name, () => {
      const { bursts } = renderScenario(scenario);
      expect(bursts).toHaveLength(scenario.lines.length);
      bursts.forEach((burst, index) => {
        const line = lineOf(burst);
        const expected = scenario.lines[index];
        if (expected === null) {
          // One step: just its row, no line over it.
          expect(line).toBeNull();
          expect(burst.querySelectorAll(".aui-working-step")).toHaveLength(1);
          return;
        }
        expect(line!.querySelector("[data-fit-text]")).toHaveTextContent(
          expected,
        );
        const chip = line!.querySelector('[data-testid="trace-result-chip"]');
        if (scenario.results[index] === undefined) expect(chip).toBeNull();
        else expect(chip).toHaveTextContent(scenario.results[index]!);
        // The Result chip is for the folded line only.
        fireEvent.click(line!);
        expect(
          line!.querySelector('[data-testid="trace-result-chip"]'),
        ).toBeNull();
      });
    });
  }

  it("counts every step, group members included, on the line", () => {
    const { bursts } = renderScenario(SCENARIOS[2]!);
    expect(lineOf(bursts[0]!)).toHaveTextContent("10 steps");
  });

  it("opens a group row into its members, the ones that found something first", () => {
    const { bursts, getByText } = renderScenario(SCENARIOS[2]!);
    fireEvent.click(lineOf(bursts[0]!)!);
    const rows = bursts[0]!.querySelectorAll(".aui-working-step");
    // The 9 lookups fold into one row; the quiet cluster check stays apart.
    expect(rows).toHaveLength(2);
    const group = within(rows[0] as HTMLElement);
    expect(group.getByText("Checked USDT in 9 wallets")).toBeTruthy();
    expect(
      [...rows[0]!.querySelectorAll("[data-chip]")].map((c) => c.textContent),
    ).toEqual(["3 chains", "0.4593 USDT", "8 empty"]);
    expect(rows[1]).toHaveAttribute("data-quiet", "true");
    fireEvent.click(getByText("Checked USDT in 9 wallets"));
    const members = bursts[0]!.querySelector(
      '[data-testid="trace-group-members"]',
    )!;
    expect(members.children).toHaveLength(9);
    expect(members.children[0]).toHaveTextContent("RabbyBase0.4593 USDT");
    expect(members.children[1]).toHaveClass("text-aomi-muted");
  });

  it("shows a counterparty contract with its package and address", () => {
    const { bursts, getByText } = renderScenario(SCENARIOS[3]!);
    fireEvent.click(lineOf(bursts[1]!)!);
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
      lineOf(bursts[1]!)!.querySelector('[data-testid="morpho-mark"]'),
    ).not.toBeNull();
  });

  it("shows Solana chains and a wallet waiting to sign", () => {
    const { bursts } = renderScenario(SCENARIOS[4]!);
    const sign = bursts[1]!;
    expect(sign).toHaveTextContent("Asked you to sign 2 transactions");
    expect(
      [...sign.querySelectorAll("[data-chip]")].map((c) => c.textContent),
    ).toEqual(["Phantom", "Solana", "Awaiting signature"]);
    expect(hasIcon(sign, ClockIcon)).toBe(true);
  });

  it("keeps every label on one line at any width", () => {
    const { container, bursts } = renderScenario(SCENARIOS[1]!);
    fireEvent.click(lineOf(bursts[1]!)!);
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
    expect(
      lineOf(bursts[1]!)!.querySelector('[data-flip="count"]'),
    ).toHaveClass("whitespace-nowrap");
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
    ).toEqual(["evm_get_block", "evm_get_logs"]);
    // With no phrase to join, the line is the first step's title.
    expect(container.querySelector("[data-fit-text]")).toHaveTextContent(
      "evm_get_block",
    );
    expect(container.querySelectorAll("[data-chip]")).toHaveLength(0);
    expect(container.querySelector(".text-aomi-danger")).not.toBeNull();
  });
});
