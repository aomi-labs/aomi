import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { afterEach, describe, expect, it } from "vitest";
import { PromotedToolParts, resolvePromotedToolParts } from "./registry";

afterEach(cleanup);

function toolPart(
  toolName: string,
  result: unknown,
  overrides: Partial<ToolCallMessagePart> = {},
): ToolCallMessagePart {
  return {
    type: "tool-call",
    toolCallId: `call-${toolName}`,
    toolName,
    args: {},
    argsText: "{}",
    result,
    ...overrides,
  };
}

describe("Display results", () => {
  it("promotes a validated display plan and keeps artifact previews sandboxed", () => {
    const plan = toolPart("display", {
      status: "rendered",
      title: "Strategy",
      format: "ui",
      spec: {
        root: "p",
        elements: {
          p: {
            type: "Plan",
            props: {
              title: "Weekly buys",
              steps: [
                { id: "start", title: "Choose a day", status: "completed" },
                { id: "review", title: "Review schedule", status: "pending" },
              ],
            },
          },
        },
      },
    });
    const artifact = toolPart(
      "display",
      {
        status: "rendered",
        format: "artifact",
        language: "html",
        title: "Preview",
        content: "<p>Schedule</p>",
      },
      { toolCallId: "artifact" },
    );
    const parts = resolvePromotedToolParts([plan, artifact]);
    expect(parts).toHaveLength(2);
    render(<PromotedToolParts parts={parts} />);
    expect(screen.getByText("Review schedule")).toBeVisible();
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "50",
    );
    expect(screen.getByTitle("Preview")).toHaveAttribute(
      "sandbox",
      "allow-scripts",
    );
    expect(
      resolvePromotedToolParts([
        { ...artifact, isError: true },
        { ...plan, result: undefined },
        toolPart("display", { status: "rendered", format: "unknown" }),
      ]),
    ).toEqual([]);
  });

  it("keeps the saved summary when a view uses a retired component", () => {
    const part = toolPart("display", {
      status: "rendered",
      format: "ui",
      summary_markdown: "Two deposits",
      spec: { root: "old", elements: { old: { type: "Stepper" } } },
    });
    render(<PromotedToolParts parts={resolvePromotedToolParts([part])} />);
    expect(screen.getByText("Two deposits")).toBeVisible();
  });

  it("renders saved dashboards and switches between chart and table", () => {
    const part = toolPart("present_ui", {
      title: "Aave vs Morpho Yield",
      summary_markdown: "Morpho leads at 7.2% APY vs Aave at 5.1% APY.",
      root: "root",
      elements: {
        root: {
          type: "Stack",
          props: { direction: "vertical" },
          children: ["metrics", "tabs", "note"],
        },
        metrics: {
          type: "Grid",
          props: { columns: 2 },
          children: ["m1", "m2"],
        },
        m1: {
          type: "Metric",
          props: {
            label: "Morpho USDC APY",
            value: "7.2%",
            change: "+2.1%",
            tone: "positive",
          },
        },
        m2: {
          type: "Metric",
          props: { label: "Aave V3 USDC APY", value: "5.1%" },
        },
        tabs: {
          type: "Tabs",
          props: {
            tabs: [
              { id: "chart", label: "APY Chart", child: "bar" },
              { id: "table", label: "Breakdown", child: "tbl" },
            ],
          },
        },
        bar: {
          type: "BarChart",
          props: {
            items: [
              { label: "Morpho", value: 7.2, displayValue: "7.2%" },
              { label: "Aave V3", value: 5.1, displayValue: "5.1%" },
            ],
          },
        },
        tbl: {
          type: "Table",
          props: {
            columns: [
              { key: "protocol", label: "Protocol" },
              { key: "tvl", label: "TVL" },
            ],
            rows: [
              { protocol: "Morpho", tvl: "$410M" },
              { protocol: "Aave V3", tvl: "$2.4B" },
            ],
          },
        },
        note: {
          type: "Callout",
          props: {
            title: "Read-only comparison",
            body: "Rates fluctuate per block.",
            tone: "info",
          },
        },
      },
    });

    const promoted = resolvePromotedToolParts([part]);
    expect(promoted).toHaveLength(1);

    render(<PromotedToolParts parts={promoted} />);
    expect(screen.getByText("Aave vs Morpho Yield")).toBeVisible();
    expect(screen.getByText("Generated view")).toBeVisible();
    expect(screen.getByText("Morpho USDC APY")).toBeVisible();
    expect(screen.getByText("Read-only comparison")).toBeVisible();

    // Tab 1 (APY Chart) is visible initially; switching to Tab 2 reveals Table.
    expect(screen.getByText("Morpho")).toBeVisible();
    expect(screen.queryByText("$410M")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Breakdown" }));
    expect(screen.getByText("$410M")).toBeVisible();
    expect(screen.getByText("$2.4B")).toBeVisible();
  });

  it("safely ignores unknown component types and prevents infinite recursion on cycles", () => {
    const part = toolPart("present_ui", {
      root: "root",
      elements: {
        root: {
          type: "Stack",
          props: {},
          children: ["safe", "rogue", "root"],
        },
        safe: {
          type: "Badge",
          props: { label: "Verified", tone: "success" },
        },
        rogue: {
          type: "RawHtmlScript",
          props: { html: "<script>alert(1)</script>" },
        },
      },
    });

    const promoted = resolvePromotedToolParts([part]);
    expect(promoted).toHaveLength(1);
    render(<PromotedToolParts parts={promoted} />);
    expect(screen.getByText("Verified")).toBeVisible();
    expect(document.querySelector("script")).toBeNull();
  });

  it("renders PlanCard with progress tracking and step badges for present_plan", () => {
    const part = toolPart("present_plan", {
      title: "Cross-chain USDC to ETH Yield",
      description: "Bridge from Arbitrum to Base, swap, and deposit.",
      steps: [
        {
          id: "bridge",
          title: "Bridge 1,000 USDC",
          badge: "Arbitrum → Base",
          status: "completed",
        },
        {
          id: "approve",
          title: "Approve USDC on Uniswap",
          badge: "Base",
          status: "in_progress",
        },
        {
          id: "swap",
          title: "Swap USDC to WETH",
          badge: "Uniswap",
          status: "pending",
        },
      ],
    });

    const promoted = resolvePromotedToolParts([part]);
    expect(promoted).toHaveLength(1);

    render(<PromotedToolParts parts={promoted} />);
    expect(screen.getByText("Cross-chain USDC to ETH Yield")).toBeVisible();
    expect(screen.getByText("1 of 3")).toBeVisible();
    expect(screen.getByText("Arbitrum → Base")).toBeVisible();
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "33",
    );
  });

  it("falls back silently on malformed present_ui or present_plan payloads", () => {
    expect(
      resolvePromotedToolParts([
        toolPart("present_ui", { root: "missing", elements: {} }),
        toolPart("present_plan", { title: "Empty", steps: [] }),
      ]),
    ).toEqual([]);
  });

  it("renders BarChart when model emits props.data alias (regression for blank chart)", () => {
    const part = toolPart("present_ui", {
      title: "Balance by network",
      summary_markdown: "Base 600, Arbitrum 300, Optimism 100",
      root: "chart",
      elements: {
        chart: {
          type: "BarChart",
          props: {
            orientation: "horizontal",
            horizontal: true,
            data: [
              { label: "Base", value: 600 },
              { label: "Arbitrum", value: 300 },
              { label: "Optimism", value: 100 },
            ],
          },
        },
      },
    });

    const promoted = resolvePromotedToolParts([part]);
    expect(promoted).toHaveLength(1);
    render(<PromotedToolParts parts={promoted} />);
    expect(screen.getByText("Balance by network")).toBeVisible();
    expect(screen.getByText("Base")).toBeVisible();
    expect(screen.getByText("600")).toBeVisible();
    expect(screen.getByText("Arbitrum")).toBeVisible();
    expect(screen.getByText("300")).toBeVisible();
    expect(screen.getByText("Optimism")).toBeVisible();
    expect(screen.getByText("100")).toBeVisible();
  });

  it("parses present_ui elements encoded as a JSON string in tool args (OpenAI strict transport)", () => {
    const part = toolPart("present_ui", undefined, {
      args: {
        title: "Strict JSON view",
        summary_markdown: "Total $1,000",
        root: "m1",
        elements: JSON.stringify({
          m1: {
            type: "Metric",
            props: {
              label: "Total Balance",
              value: 1000,
              delta: "+5%",
              tone: "positive",
            },
          },
        }),
      },
    });

    const promoted = resolvePromotedToolParts([part]);
    expect(promoted).toHaveLength(1);
    render(<PromotedToolParts parts={promoted} />);
    expect(screen.getByText("Strict JSON view")).toBeVisible();
    expect(screen.getByText("Total Balance")).toBeVisible();
    expect(screen.getByText("1000")).toBeVisible();
    expect(screen.getByText("+5%")).toBeVisible();
  });
});
