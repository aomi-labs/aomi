import { act, fireEvent, render } from "@testing-library/react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChatViewContext } from "../../../react/src/state/use-chat-view";
import { createChatViewStore } from "../../../react/src/state/chat-view-store";
import type { TaskRunState } from "@aomi-labs/react";

vi.mock("./markdown-text", () => ({
  MarkdownText: () => null,
}));

import { amount, BASE, status, step, wallet } from "@/test/trace-fixtures";
import {
  agentStepCount,
  visibleAgentSteps,
  WorkingAgent,
} from "./working-agent";

const makeRun = (over: Partial<TaskRunState> = {}): TaskRunState => ({
  agentId: "task-agent:9f2c1a2b3c4d",
  callId: "call-1",
  agent: "aomi/main",
  label: "swap-worker",
  status: "running",
  startedAt: Date.now(),
  steps: [],
  ...over,
});

const rowOf = (container: HTMLElement): HTMLElement => {
  const row = container.querySelector<HTMLElement>(".aui-working-agent");
  if (!row) throw new Error("no agent row rendered");
  return row;
};

describe("WorkingAgent", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens only the selected child when two failures have the same display text", () => {
    const run = makeRun({
      steps: ["Read vaults", "Read deposits"].map((topic, i) => ({
        kind: "tool_call" as const,
        toolName: "portfolio_read",
        args: { topic, view: "positions" },
        display: step("Checked", topic, {
          chips: [status("failed", "Failed")],
        }),
        resultPreview: '{"error":"unavailable"}',
        childSeq: i + 1,
      })),
    });
    const { container } = render(
      <ChatViewContext.Provider
        value={{ threadId: "chat", store: createChatViewStore() }}
      >
        <WorkingAgent agentId="a" run={run} active animate={false} />
      </ChatViewContext.Provider>,
    );
    const rows = container.querySelectorAll(".aui-working-step-header");
    expect(rows).toHaveLength(2);
    fireEvent.click(rows[0]!);
    expect(rows[0]).toHaveAttribute("aria-expanded", "true");
    expect(rows[1]).toHaveAttribute("aria-expanded", "false");
  });

  it("mounts expanded while the run is live", () => {
    const { container } = render(
      <WorkingAgent agentId="a" run={makeRun()} active animate={false} />,
    );

    const row = rowOf(container);
    expect(row.dataset.open).toBe("true");
    expect(row.dataset.live).toBe("true");
    expect(row).toHaveTextContent("swap-worker");
  });

  it("folds itself a beat after the run goes terminal", () => {
    const { container, rerender } = render(
      <WorkingAgent agentId="a" run={makeRun()} active animate={false} />,
    );
    expect(rowOf(container).dataset.open).toBe("true");

    rerender(
      <WorkingAgent
        agentId="a"
        run={makeRun({
          status: "completed",
          message: "staged 1 swap",
          durationMs: 12400,
        })}
        active={false}
        animate={false}
      />,
    );
    expect(rowOf(container).dataset.open).toBe("true");

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(rowOf(container).dataset.open).toBe("false");
    expect(rowOf(container)).toHaveTextContent("staged 1 swap");
  });

  it("keeps a folded staging run's absolute content inside its clip", () => {
    // Trimmed from a real "send 1 wei to self" delegation: the child's report
    // links an address, and the explorer link's sr-only label is absolute.
    // Unless the fold's clip is its containing block, that label escapes the
    // folded rail, stretches the trace's scroll height, and the live trace
    // follows it to the bottom: header "Working · 9 steps" over a blank body.
    const report =
      "1. Pending ID `1` — Base: send exactly 1 wei to self. Sender: " +
      "[0xda65d415cc9d5ddc2a08bdffc996750755fc3cf0](https://basescan.org/address/0xda65d415cc9d5ddc2a08bdffc996750755fc3cf0).";
    const { container } = render(
      <WorkingAgent
        agentId="task-agent:f08bbd5e16868fff16151584fb78e450"
        run={makeRun({
          label: "Prepare self-transfer",
          steps: [
            {
              kind: "tool_call",
              toolName: "evm_stage_tx",
              args: { kind: "native_transfer", value: "1", chain_id: 8453 },
              resultPreview: '{"chain_id":8453,"value":"1"}',
              childSeq: 1,
            },
            {
              kind: "tool_call",
              toolName: "evm_simulate",
              args: { transactions: [{ id: 1 }] },
              resultPreview: '{"status":"passed"}',
              childSeq: 2,
            },
            { kind: "note", text: report, childSeq: 3 },
          ],
          status: "completed",
          message: report,
          stagedCount: 1,
          stepCount: 2,
          durationMs: 18591,
        })}
        active={false}
        animate={false}
      />,
    );
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(rowOf(container).dataset.open).toBe("false");
    const clip = container.querySelector(".aui-working-agent-rail")
      ?.parentElement as HTMLElement;
    expect(clip).toHaveClass("overflow-hidden");
    expect(clip).toHaveClass("relative");
  });

  it("renders a structured child return as a readable preview", () => {
    const { container } = render(
      <WorkingAgent
        agentId="a"
        run={makeRun({
          status: "completed",
          message: JSON.stringify({
            fees: "~$0.0053 gas; $0.0001 route fee",
            output: "0.0000265986 WETH",
          }),
          stagedCount: 2,
          durationMs: 153000,
        })}
        active={false}
        animate={false}
      />,
    );

    const summary = container.querySelector(".aui-working-agent-summary");
    expect(summary).toHaveTextContent(
      "Fees: ~$0.0053 gas; $0.0001 route fee · Output: 0.0000265986 WETH",
    );
    expect(summary).not.toHaveTextContent('{"fees"');
  });

  it("uses the full returned note when the completion preview was truncated", () => {
    const state = makeRun({
      status: "completed",
      message: '{"input":"0.000058926935921387 WETH","output":"0.109671 USDC…',
      steps: [
        {
          kind: "tool_call",
          toolName: "evm_get_account_info",
          args: null,
          resultPreview: "",
          childSeq: 1,
        },
        {
          kind: "tool_call",
          toolName: "thread_return",
          args: null,
          resultPreview: "",
          childSeq: 2,
        },
        {
          kind: "note",
          text: JSON.stringify({
            input: "0.000058926935921387 WETH",
            output: "0.109671 USDC",
            minimum: "0.109122 USDC",
          }),
          childSeq: 3,
        },
      ],
      stagedCount: 2,
      durationMs: 156000,
    });
    const { container } = render(
      <WorkingAgent agentId="a" run={state} active={false} animate={false} />,
    );

    const summary = container.querySelector(".aui-working-agent-summary");
    expect(summary).toHaveTextContent(
      "Input: 0.000058926935921387 WETH · Output: 0.109671 USDC · Minimum: 0.109122 USDC",
    );

    const visible = visibleAgentSteps(state);
    expect(visible[visible.length - 1]).toMatchObject({
      kind: "note",
      text: "Input: 0.000058926935921387 WETH · Output: 0.109671 USDC · Minimum: 0.109122 USDC",
    });
    expect(
      container.querySelectorAll(".aui-working-agent-rail .aui-working-note"),
    ).toHaveLength(1);
  });

  it("extracts an explicitly named summary from a structured child return", () => {
    const { container } = render(
      <WorkingAgent
        agentId="a"
        run={makeRun({
          status: "completed",
          message: JSON.stringify({ summary: "Simulation passed" }),
        })}
        active={false}
        animate={false}
      />,
    );

    expect(
      container.querySelector(".aui-working-agent-summary"),
    ).toHaveTextContent("Simulation passed");
    expect(
      container.querySelectorAll(".aui-working-agent-rail .aui-working-note"),
    ).toHaveLength(1);
  });

  it("never auto-changes a row the reader has toggled", () => {
    const { container, rerender } = render(
      <WorkingAgent agentId="a" run={makeRun()} active animate={false} />,
    );

    fireEvent.click(
      container.querySelector<HTMLElement>(".aui-working-agent-header")!,
    );
    expect(rowOf(container).dataset.open).toBe("false");

    // Still live, more steps land: the row is not re-expanded.
    rerender(
      <WorkingAgent
        agentId="a"
        run={makeRun({
          steps: [{ kind: "note", text: "Looking up the mint", childSeq: 1 }],
        })}
        active
        animate={false}
      />,
    );
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(rowOf(container).dataset.open).toBe("false");
  });

  it("keeps a reader-opened finished row open", () => {
    const { container } = render(
      <WorkingAgent
        agentId="a"
        run={makeRun({ status: "completed", durationMs: 4000 })}
        active={false}
        animate={false}
      />,
    );
    // Terminal at mount (scrollback) starts folded.
    expect(rowOf(container).dataset.open).toBe("false");

    fireEvent.click(
      container.querySelector<HTMLElement>(".aui-working-agent-header")!,
    );
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(rowOf(container).dataset.open).toBe("true");
  });

  it("marks how a run ended in the muted ink, with a readable status", () => {
    const completed = render(
      <WorkingAgent
        agentId="a"
        run={makeRun({ status: "completed" })}
        active={false}
        animate={false}
      />,
    );
    const header = completed.container.querySelector(
      ".aui-working-agent-header",
    )!;
    expect(header).toHaveTextContent("Done");
    expect(
      completed.container.querySelector(
        ".text-aomi-success, .text-aomi-danger, [style*='color']",
      ),
    ).toBeNull();
    completed.unmount();

    for (const [status, text] of [
      ["failed", "Failed"],
      ["stalled", "Stalled"],
      ["cancelled", "Cancelled"],
    ] as const) {
      const failed = render(
        <WorkingAgent
          agentId="a"
          run={makeRun({ status })}
          active={false}
          animate={false}
        />,
      );
      expect(
        failed.container.querySelector(".aui-working-agent-header"),
      ).toHaveTextContent(text);
      expect(failed.container.querySelector(".text-aomi-danger")).toBeNull();
      failed.unmount();
    }
  });

  it("lets a long name shrink before the count and caret", () => {
    const { container } = render(
      <WorkingAgent
        agentId="a"
        run={makeRun({
          status: "completed",
          label: "a-very-long-delegated-agent-name-that-cannot-fit-at-280px",
        })}
        active={false}
        animate={false}
      />,
    );
    const label = container.querySelector(".aui-working-agent-label")!;
    expect(label).toHaveClass("min-w-0", "truncate", "whitespace-nowrap");
    expect(label).not.toHaveClass("shrink-0");
    expect(container.querySelector(".aui-working-agent-count")).toHaveClass(
      "shrink-0",
    );
  });

  it("marks a child step whose serialized result is an error as failed", () => {
    const { container } = render(
      <WorkingAgent
        agentId="a"
        run={makeRun({
          status: "completed",
          steps: [
            {
              kind: "tool_call",
              toolName: "evm_get_block",
              args: {},
              resultPreview: '{"error":"unavailable"}',
              childSeq: 1,
            },
            {
              kind: "tool_call",
              toolName: "evm_get_logs",
              args: {},
              resultPreview: '{"logs":[]}',
              childSeq: 2,
            },
          ],
        })}
        active={false}
        animate={false}
      />,
    );
    fireEvent.click(
      container.querySelector<HTMLElement>(".aui-working-agent-header")!,
    );
    const rows = [...container.querySelectorAll(".aui-working-step")];
    expect(rows.map((row) => row.textContent)).toEqual([
      "evm_get_blockFailed",
      "evm_get_logsFinished",
    ]);
  });

  it("renders a child step's own display: icon, done title and chips", () => {
    // task_activity (kind tool_call) carries the child's display (TD-HOST4).
    const balance = step("Checked", "USDC balance", {
      icon: "glyph:coins",
      chips: [BASE, amount(BASE, "0.4593", "USDC"), wallet("rabby", "Rabby")],
    });
    const failedRead = step("Checked", "transaction", {
      icon: "glyph:search",
      chips: [BASE, status("failed", "Failed")],
    });
    const run = makeRun({
      status: "running",
      steps: [
        {
          kind: "tool_call",
          toolName: "portfolio_read",
          args: { view: "balance" },
          resultPreview: '{"view":"balance","balance":"0.4593"}',
          display: balance,
          childSeq: 1,
        },
        {
          kind: "tool_call",
          toolName: "get_transaction",
          args: {},
          resultPreview: '{"error":"not found"}',
          display: failedRead,
          childSeq: 2,
        },
      ],
    });
    const { container, rerender } = render(
      <WorkingAgent agentId="a" run={run} active animate={false} />,
    );
    const header = container.querySelector<HTMLElement>(
      ".aui-working-agent-header",
    )!;
    if (header.getAttribute("aria-expanded") !== "true")
      fireEvent.click(header);
    const rows = [
      ...container.querySelectorAll<HTMLElement>(".aui-working-step"),
    ];
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Checked USDC balance");
    expect(rows[0]).not.toHaveTextContent("portfolio_read");
    expect(
      [...rows[0]!.querySelectorAll<HTMLElement>("[data-chip]")].map(
        (chip) => chip.textContent,
      ),
    ).toEqual(["Base", "0.4593 USDC", "Rabby"]);
    expect(
      rows[0]!.querySelector<HTMLElement>("[data-token-mark]")?.dataset
        .tokenMark,
    ).toBe("/api/tokens/usdc/icon");
    expect(rows[1]).toHaveTextContent("Checked transaction");
    expect(rows[1]).toHaveTextContent("Failed");

    // Folded while live, the header names the newest step by its display.
    fireEvent.click(header);
    rerender(<WorkingAgent agentId="a" run={run} active animate={false} />);
    expect(
      container.querySelector(".aui-working-agent-summary"),
    ).toHaveTextContent("Checked transaction");
  });

  it("RV-WIDGET2 A10: a live child's newest step is complete, so its error shows", () => {
    // The host pushes a child's tool row only once the call has finished.
    const { container } = render(
      <WorkingAgent
        agentId="a"
        run={makeRun({
          status: "running",
          steps: [
            {
              kind: "tool_call",
              toolName: "evm_get_block",
              args: {},
              resultPreview: '{"error":"unavailable"}',
              childSeq: 1,
            },
          ],
        })}
        active
        animate={false}
      />,
    );
    const header = container.querySelector<HTMLElement>(
      ".aui-working-agent-header",
    )!;
    if (header.getAttribute("aria-expanded") !== "true")
      fireEvent.click(header);
    const rows = [...container.querySelectorAll(".aui-working-step")];
    expect(rows.map((row) => row.textContent)).toEqual(["evm_get_blockFailed"]);
  });

  it("renders child steps behind the rail and counts them", () => {
    const { container } = render(
      <WorkingAgent
        agentId="a"
        run={makeRun({
          steps: [
            { kind: "note", text: "Fetching a quote", childSeq: 1 },
            {
              kind: "tool_call",
              toolName: "get_chain_context",
              args: { chain_id: 1 },
              resultPreview: '{"chain_id":1,"block_number":7}',
              childSeq: 2,
            },
          ],
          status: "completed",
          stepCount: 2,
          durationMs: 3000,
        })}
        active={false}
        animate={false}
      />,
    );

    const rail = container.querySelector(".aui-working-agent-rail");
    expect(rail).not.toBeNull();
    expect(rail?.querySelectorAll(".aui-working-step")).toHaveLength(1);
    expect(rail?.querySelectorAll(".aui-working-note")).toHaveLength(1);
    // Notes render but are not steps: the count is visible tool calls only,
    // matching the backend's "steps = tool_call activities" semantics.
    expect(
      container.querySelector(".aui-working-agent-count")?.textContent,
    ).toBe("1 step · 3s");
  });

  it("says the child is still working once its newest step goes quiet", () => {
    const run = makeRun({
      startedAt: Date.now() - 40_000,
      lastActivityAt: Date.now(),
      steps: [
        {
          kind: "tool_call",
          toolName: "get_chain_context",
          args: { chain_id: 1 },
          resultPreview: "{}",
          childSeq: 1,
        },
      ],
    });
    const { container } = render(
      <WorkingAgent agentId="a" run={run} active animate={false} />,
    );
    expect(container.querySelector(".aui-working-agent-idle")).toBeNull();

    act(() => {
      vi.advanceTimersByTime(12_000);
    });
    expect(
      container.querySelector(".aui-working-agent-idle")?.textContent,
    ).toBe("working · last step 12s ago");
  });

  it("excludes lookup-only steps from the reported child count while preserving search errors", () => {
    const search = {
      kind: "tool_call" as const,
      toolName: "tool_search",
      args: null,
      resultPreview: "{}",
      childSeq: 1,
    };
    const run = makeRun({ steps: [search], stepCount: 1 });
    expect(agentStepCount(run)).toBe(0);
    const failure = { ...search, resultPreview: '{"is_error":true}' };
    expect(visibleAgentSteps(makeRun({ steps: [failure] }))).toEqual([failure]);
  });

  it("hides protocol plumbing from the rail", () => {
    const { container } = render(
      <WorkingAgent
        agentId="a"
        run={makeRun({
          steps: [
            {
              kind: "tool_call",
              toolName: "get_chain_context",
              args: null,
              resultPreview: "",
              childSeq: 1,
            },
            { kind: "note", text: '{"staged":[{"tx_id":1}]}', childSeq: 2 },
            {
              kind: "tool_call",
              toolName: "thread_return",
              args: { status: "completed" },
              resultPreview: "",
              childSeq: 3,
            },
          ],
          status: "completed",
          stepCount: 3,
          durationMs: 2000,
        })}
        active={false}
        animate={false}
      />,
    );

    // thread_return and raw-JSON "notes" are internal — neither rendered
    // nor counted.
    const rail = container.querySelector(".aui-working-agent-rail");
    expect(rail?.querySelectorAll(".aui-working-step")).toHaveLength(1);
    expect(rail?.querySelectorAll(".aui-working-note")).toHaveLength(0);
    expect(
      container.querySelector(".aui-working-agent-count")?.textContent,
    ).toBe("1 step · 2s");
  });

  it("degrades to the transcript part when there is no sidecar", () => {
    const tool = {
      type: "tool-call",
      argsText: "{}",
      toolCallId: "tool_1",
      toolName: "task",
      args: { agent: "aomi/main", label: "approvals-auditor", prompt: "audit" },
      result: {
        agent_id: "task-agent:9f2c1a2b3c4d",
        status: "completed",
        staged_count: 2,
      },
    } satisfies ToolCallMessagePart;

    const { container } = render(
      <WorkingAgent
        agentId="task-agent:9f2c1a2b3c4d"
        tool={tool}
        active={false}
        animate={false}
      />,
    );

    const row = rowOf(container);
    expect(row.dataset.live).toBe("false");
    expect(row).toHaveTextContent("approvals-auditor");
    expect(row).toHaveTextContent("Staged 2");
    expect(
      container.querySelector(".aui-working-agent-staged-icon"),
    ).not.toBeNull();
    expect(
      container.querySelector(".aui-working-agent-rail")?.children.length,
    ).toBe(0);
  });
});
