import { act, fireEvent, render } from "@testing-library/react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FlowArrowIcon } from "@/icons/ui-icons";
import { ChatViewContext } from "../../../react/src/state/use-chat-view";
import { createChatViewStore } from "../../../react/src/state/chat-view-store";
import type { TaskRunState } from "@aomi-labs/react";

vi.mock("./markdown-text", async () => {
  const { useMessagePartText } = await vi.importActual<
    typeof import("@assistant-ui/react")
  >("@assistant-ui/react");
  return {
    MarkdownText: ({
      reply,
      replyTools,
    }: {
      reply?: boolean | "labels";
      replyTools?: { toolName: string }[];
    }) => (
      <span
        data-reply={reply === true ? "true" : undefined}
        data-labels={reply === "labels" ? "true" : undefined}
        data-tools={replyTools?.map((t) => t.toolName).join(",")}
      >
        {useMessagePartText().text}
      </span>
    ),
  };
});

import {
  amount,
  BASE,
  count,
  status,
  step,
  wallet,
} from "@/test/trace-fixtures";
import {
  agentStepCount,
  transcriptAgent,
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

  it("keeps completed research and resumed tasks distinct after the same final read", () => {
    const child = (label: string, resumed = false) => (
      <WorkingAgent
        viewKey="research"
        agentId="child"
        active={false}
        animate={false}
        run={makeRun({
          status: "completed",
          label,
          resumed,
          steps: [
            {
              kind: "tool_call",
              childSeq: 1,
              toolName: "svm_get_account_info",
              args: null,
              resultPreview: "",
              display: step("Checked", "token mint", { chips: [BASE] }),
            },
          ],
        })}
      />
    );
    const { container, rerender } = render(child("Check balances"));
    const header = container.querySelector<HTMLElement>(
      ".aui-working-agent-header",
    )!;
    expect(header).toHaveTextContent("Check balances");
    expect(header).not.toHaveTextContent("token mint");
    expect(header.querySelector("[data-chip]")).toBeNull();
    rerender(child("Research pool", true));
    expect(header).toHaveTextContent("Research pool · resumed");
    fireEvent.click(header);
    expect(container.querySelector(".aui-working-step")).toHaveTextContent(
      "Checked token mint",
    );
    expect(header).toHaveTextContent("Research pool · resumed");
    rerender(child(""));
    if (header.getAttribute("aria-expanded") === "true")
      fireEvent.click(header);
    // Nothing names it, so what it last did still says something.
    expect(header).toHaveTextContent("SubagentBase");
  });

  it("keeps a recovered failure inside the workflow and leaves the report to the parent", () => {
    const run = makeRun({
      agent: "workflow",
      status: "completed",
      message: "Portfolio total…",
      steps: [
        { kind: "note", text: "Checking prices", childSeq: 1 },
        {
          kind: "tool_call",
          toolName: "list_skills",
          args: {},
          failed: true,
          display: step("Listed", "skills", {
            chips: [status("failed", "Failed")],
          }),
          resultPreview: "Failed",
          childSeq: 2,
        },
        { kind: "note", text: "Portfolio total is $110.62", childSeq: 3 },
      ],
    });
    expect(visibleAgentSteps(run)).toEqual(run.steps.slice(0, 2));
    const { container } = render(
      <ChatViewContext.Provider
        value={{ threadId: "chat", store: createChatViewStore() }}
      >
        <WorkingAgent
          viewKey={run.callId}
          agentId={run.agentId}
          run={run}
          active={false}
          animate={false}
        />
      </ChatViewContext.Provider>,
    );
    const header = container.querySelector(".aui-working-agent-header")!;
    expect(header.textContent).not.toContain("Failed");
    fireEvent.click(header);
    expect(container.textContent).toContain("Failed");
    expect(container.textContent).not.toContain("Portfolio total");
  });

  it("uses only the current attempt's tools to render labels in a child note", () => {
    const attempt = (callId: string, toolName: string) =>
      makeRun({
        callId,
        status: "completed",
        steps: [
          {
            kind: "tool_call",
            childSeq: 1,
            toolName,
            args: null,
            resultPreview: "",
            display: step("Checked", "price", { chips: [BASE] }),
          },
          { kind: "note", childSeq: 2, text: "Result {{out:abc/x0}}" },
        ],
      });
    const { container } = render(
      <ChatViewContext.Provider
        value={{ threadId: "chat", store: createChatViewStore() }}
      >
        <WorkingAgent
          viewKey="call-1"
          agentId="child"
          run={{
            ...attempt("call-2", "evm_call"),
            earlier: [attempt("call-1", "portfolio_read")],
          }}
          active={false}
          animate={false}
        />
      </ChatViewContext.Provider>,
    );
    fireEvent.click(container.querySelector(".aui-working-agent-header")!);
    expect(
      Array.from(container.querySelectorAll("[data-labels]"), (note) =>
        note.getAttribute("data-tools"),
      ),
    ).toEqual(["portfolio_read", "evm_call"]);
    expect(container.querySelector("[data-reply]")).toBeNull();
  });

  it("keeps a retry detail open when an earlier invocation gains a late note", () => {
    const failed = (topic: string) => ({
      kind: "tool_call" as const,
      toolName: "portfolio_read",
      args: { topic, view: "positions" },
      display: step("Checked", topic, { chips: [status("failed", "Failed")] }),
      resultPreview: '{"error":"unavailable"}',
      childSeq: 1,
    });
    const first = makeRun({ status: "failed", steps: [failed("Read vaults")] });
    const retry = makeRun({
      callId: "call-2",
      steps: [failed("Read deposits")],
    });
    const store = createChatViewStore();
    const child = (prior: TaskRunState, latest: TaskRunState) => (
      <ChatViewContext.Provider value={{ threadId: "chat", store }}>
        <WorkingAgent
          viewKey="call-1"
          agentId="a"
          run={{ ...latest, earlier: [prior] }}
          active={latest.status === "running"}
          animate={false}
        />
      </ChatViewContext.Provider>
    );
    const { container, rerender } = render(child(first, retry));
    const header = container.querySelector(".aui-working-agent-header")!;
    // It may still be tried again, so it is not called failed yet.
    expect(header).not.toHaveTextContent("Failed");
    fireEvent.click(header);
    const tools = () => container.querySelectorAll(".aui-working-step-header");
    expect(tools()).toHaveLength(2);
    fireEvent.click(tools()[1]!);
    const late = {
      ...first,
      steps: [
        ...first.steps,
        {
          kind: "tool_call" as const,
          toolName: "thread_return",
          args: null,
          resultPreview: "",
          childSeq: 2,
        },
        {
          kind: "note" as const,
          text: '{"summary":"[Report](https://example.com)"}',
          childSeq: 3,
        },
      ],
    };
    rerender(child(late, retry));
    expect(tools()[0]).toHaveAttribute("aria-expanded", "false");
    expect(tools()[1]).toHaveAttribute("aria-expanded", "true");
    expect(container).toHaveTextContent("[Report](https://example.com)");
    fireEvent.click(header);
    rerender(
      child(
        late,
        makeRun({ callId: "call-2", status: "completed", message: "Resolved" }),
      ),
    );
    expect(header).toHaveTextContent("Done");
    expect(header).not.toHaveTextContent("Failed");
  });

  it.each(["aomi/main", "program"])(
    "shows the workflow glyph before %s returns a result",
    (agent) => {
      const run = makeRun({ agent, label: "Brief", toolName: "run_workflow" });
      const { container } = render(
        <WorkingAgent
          viewKey={run.callId}
          agentId={run.agentId}
          run={run}
          active
          animate={false}
        />,
      );
      const arrow = render(<FlowArrowIcon />).container.querySelector("svg")!;
      const row = rowOf(container);
      expect(row).toHaveTextContent("Brief");
      expect(row.querySelector(".aui-working-agent-bot")?.innerHTML).toBe(
        arrow.innerHTML,
      );
    },
  );

  it("starts collapsed while the run is live", () => {
    const { container } = render(
      <WorkingAgent
        viewKey="call-1"
        agentId="a"
        run={makeRun()}
        active
        animate={false}
      />,
    );

    const row = rowOf(container);
    expect(row.dataset.open).toBe("false");
    expect(row.dataset.live).toBe("true");
    expect(row).toHaveTextContent("swap-worker");
  });

  it("folds a child that finishes without any detail to expand", () => {
    const trace = (status: TaskRunState["status"]) => (
      <WorkingAgent
        viewKey="call-1"
        agentId="a"
        run={makeRun({ status })}
        active={status === "running"}
        animate={false}
      />
    );
    const { container, rerender } = render(trace("running"));
    const button = container.querySelector(".aui-working-agent-header")!;
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    rerender(trace("completed"));
    expect(button).toBeDisabled();
    expect(rowOf(container).dataset.open).toBe("false");
    expect(button.nextElementSibling).toHaveAttribute("aria-hidden", "true");
  });

  it("keeps live work open after the run goes terminal", () => {
    const { container, rerender } = render(
      <WorkingAgent
        viewKey="call-1"
        agentId="a"
        run={makeRun()}
        active
        animate={false}
      />,
    );
    fireEvent.click(
      container.querySelector<HTMLElement>(".aui-working-agent-header")!,
    );
    expect(rowOf(container).dataset.open).toBe("true");

    rerender(
      <WorkingAgent
        viewKey="call-1"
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
    expect(rowOf(container).dataset.open).toBe("true");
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
        viewKey="call-1"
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

  it("keeps the Markdown answer in the expanded notes only", () => {
    const { container } = render(
      <WorkingAgent
        viewKey="call-1"
        agentId="a"
        active={false}
        animate={false}
        run={makeRun({
          status: "completed",
          message: "ETH **$1,371** from [source](https://example.com)",
        })}
      />,
    );
    const header = container.querySelector(".aui-working-agent-header")!;
    expect(header).not.toHaveTextContent("$1,371");
    expect(header.querySelector("a")).toBeNull();
    expect(container.querySelector(".aui-working-note")).toHaveTextContent(
      "ETH **$1,371**",
    );
    expect(container.querySelector(".aui-working-agent-bot")).toBeTruthy();
  });

  it("renders a structured child return as a readable preview", () => {
    const { container } = render(
      <WorkingAgent
        viewKey="call-1"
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

    const summary = container.querySelector(
      ".aui-working-agent-rail .aui-working-note",
    );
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
      <WorkingAgent
        viewKey="call-1"
        agentId="a"
        run={state}
        active={false}
        animate={false}
      />,
    );

    const summary = container.querySelector(
      ".aui-working-agent-rail .aui-working-note",
    );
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
        viewKey="call-1"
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
      container.querySelector(".aui-working-agent-rail .aui-working-note"),
    ).toHaveTextContent("Simulation passed");
    expect(
      container.querySelectorAll(".aui-working-agent-rail .aui-working-note"),
    ).toHaveLength(1);
  });

  it("never auto-changes a row the reader has toggled", () => {
    const { container, rerender } = render(
      <WorkingAgent
        viewKey="call-1"
        agentId="a"
        run={makeRun()}
        active
        animate={false}
      />,
    );

    fireEvent.click(
      container.querySelector<HTMLElement>(".aui-working-agent-header")!,
    );
    fireEvent.click(
      container.querySelector<HTMLElement>(".aui-working-agent-header")!,
    );
    expect(rowOf(container).dataset.open).toBe("false");

    // Still live, more steps land: the row is not re-expanded.
    rerender(
      <WorkingAgent
        viewKey="call-1"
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
        viewKey="call-1"
        agentId="a"
        run={makeRun({
          status: "completed",
          durationMs: 4000,
          message: "Done.",
        })}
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
        viewKey="call-1"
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
          viewKey="call-1"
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

  it("lets a long name shrink before the caret", () => {
    const { container } = render(
      <WorkingAgent
        viewKey="call-1"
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
    expect(container.querySelector(".aui-working-agent-count")).toBeNull();
  });

  it("marks a child step whose serialized result is an error as failed", () => {
    const { container } = render(
      <WorkingAgent
        viewKey="call-1"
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
      "evm_get_logsDone",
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
          toolName: "evm_call",
          args: {},
          resultPreview: '{"error":"not found"}',
          display: failedRead,
          childSeq: 2,
        },
      ],
    });
    const { container, rerender } = render(
      <WorkingAgent
        viewKey="call-1"
        agentId="a"
        run={run}
        active
        animate={false}
      />,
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
    // The step it is on may still be tried again.
    expect(rows[1]).toHaveTextContent("Checked transaction…");
    expect(rows[1]).not.toHaveTextContent("Failed");

    // Folded, the header keeps the helper's name and counts its steps.
    fireEvent.click(header);
    rerender(
      <WorkingAgent
        viewKey="call-1"
        agentId="a"
        run={run}
        active
        animate={false}
      />,
    );
    expect(
      container.querySelector(".aui-working-agent-header"),
    ).toHaveTextContent(/swap-worker.*2 steps/);
  });

  it("RV-WIDGET2 A10: a live child's newest step is complete, so its error shows", () => {
    // The host pushes a child's tool row only once the call has finished.
    const { container } = render(
      <WorkingAgent
        viewKey="call-1"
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
        viewKey="call-1"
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
    expect(
      container.querySelector(".aui-working-agent-header"),
    ).not.toHaveTextContent("3s");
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
      <WorkingAgent
        viewKey="call-1"
        agentId="a"
        run={run}
        active
        animate={false}
      />,
    );
    fireEvent.click(
      container.querySelector<HTMLElement>(".aui-working-agent-header")!,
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
        viewKey="call-1"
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
    expect(container.querySelector(".aui-working-agent-count")).toBeNull();
  });

  it("updates the folded line with simulation movements and drops them on failure", () => {
    const simulation = step("Simulated", "USDC swap", {
      icon: "glyph:simulate",
      chips: [BASE, count(3, "transactions")],
      moves: [
        {
          into: ["call:3"],
          chips: [
            amount(BASE, "0.1", "USDC", {
              direction: "out",
              label: "−0.1 USDC",
            }),
            amount(BASE, "0.09976", "USDT", {
              direction: "in",
              label: "+0.09976 USDT",
            }),
          ],
        },
      ],
    });
    const trace = (display: typeof simulation, done = false) => (
      <WorkingAgent
        viewKey="call-1"
        agentId="a"
        active={!done}
        animate={false}
        run={makeRun({
          status: done ? "completed" : "running",
          label: "Prepare stablecoin swap",
          stagedCount: done ? 3 : undefined,
          steps: [
            ...(done
              ? [
                  {
                    kind: "tool_call" as const,
                    childSeq: 0,
                    toolName: "swap_prepare",
                    args: null,
                    resultPreview: "{}",
                    display: step("Prepared", "stablecoin swap", {
                      refs: ["call:1", "call:2", "call:3"],
                    }),
                  },
                ]
              : []),
            {
              kind: "tool_call",
              childSeq: 1,
              toolName: done ? "evm_simulate" : "evm_get_context",
              args: null,
              resultPreview: "{}",
              display,
            },
            { kind: "note", childSeq: 2, text: "Long **private** summary" },
          ],
        })}
      />
    );
    const { container, rerender } = render(
      trace(step("Checked", "balance", { chips: [BASE], quiet: true })),
    );
    const header = container.querySelector(".aui-working-agent-header")!;
    expect(header).toHaveTextContent("Prepare stablecoin swap");
    expect(header.querySelector("[data-chip]")).toHaveTextContent("Base");
    rerender(trace(simulation, true));
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(header).toHaveTextContent("Prepare stablecoin swap");
    expect(header).not.toHaveTextContent("private");
    expect(
      [...header.querySelectorAll("[data-chip]")].map((c) => c.textContent),
    ).toEqual(["Base", "0.1 USDC to 0.09976 USDT", "3 transactions"]);
    rerender(
      trace({ ...simulation, chips: [status("failed", "Failed")] }, true),
    );
    // No later try worked, so the failure is what it came to.
    expect(header).toHaveTextContent("Failed");
    expect(header).not.toHaveTextContent("0.09976");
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
        viewKey="call-1"
        agentId="task-agent:9f2c1a2b3c4d"
        tool={tool}
        active={false}
        animate={false}
      />,
    );

    const row = rowOf(container);
    expect(row.dataset.live).toBe("false");
    expect(row).toHaveTextContent("approvals-auditor");
    expect(row.querySelector("button")).toBeDisabled();
    expect(row).toHaveTextContent("2 transactions");
    expect(
      container.querySelector(".aui-working-agent-rail .aui-trace-row"),
    ).toBeNull();
  });
});

it("restores script workflow steps from public results without echoing private arguments", () => {
  const result = {
    status: "failed",
    agent_id: "program:call-1",
    steps: [
      { tool: "wallets", ok: true },
      { tool: "swap", ok: false, error: "private details" },
    ],
    staged_count: 1,
  };
  const restored = transcriptAgent(result.agent_id, {
    type: "tool-call",
    toolName: "run_workflow",
    toolCallId: "call-1",
    args: { program: "private program" },
    argsText: "{}",
    result,
  });
  expect(restored).toMatchObject({
    label: "Run workflow",
    status: "failed",
    stagedCount: 1,
    steps: [
      { toolName: "wallets", resultPreview: "Done" },
      { toolName: "swap", resultPreview: "Failed" },
    ],
  });
  expect(JSON.stringify(restored)).not.toContain("private");
});

it("keeps a single child answer when completion repeats a truncated table", () => {
  const text = "Rabby portfolio\n\n| Network | USD |\n|---|---|\n| Base | 5 |";
  const steps = [{ kind: "note" as const, childSeq: 1, text }];
  expect(
    visibleAgentSteps(makeRun({ steps, message: text.slice(0, 30) + "…" })),
  ).toEqual(steps);
});

it.each([
  ["main", "Brief"],
  ["take-profit", "Brief · Take profit"],
])("keeps the saved name on a workflow's %s run", (name, label) => {
  const result = {
    workflow_name: "Brief",
    status: "completed",
    results: [{ agent_id: "child", status: "completed", staged_count: 0 }],
  };
  const restored = transcriptAgent("child", {
    type: "tool-call",
    toolName: "run_workflow",
    toolCallId: "workflow-1",
    args: { run: name },
    argsText: "{}",
    result,
  });
  expect(restored).toMatchObject({
    label,
    agent: "workflow",
    status: "completed",
  });
});

it("renders child notes as replies only inside program and workflow runs", () => {
  const steps = [{ kind: "note" as const, text: "Checked {{x}}", childSeq: 1 }];
  const replies = (run: TaskRunState, tool?: ToolCallMessagePart): number => {
    const { container, unmount } = render(
      <ChatViewContext.Provider
        value={{ threadId: "chat", store: createChatViewStore() }}
      >
        <WorkingAgent
          viewKey={run.callId}
          agentId={run.agentId}
          run={run}
          tool={tool}
          active={false}
          animate={false}
        />
      </ChatViewContext.Provider>,
    );
    fireEvent.click(container.querySelector(".aui-working-agent-header")!);
    const count = container.querySelectorAll("[data-reply]").length;
    unmount();
    return count;
  };
  expect(replies(makeRun({ status: "completed", steps }))).toBe(0);
  expect(
    replies(makeRun({ status: "completed", steps }), {
      type: "tool-call",
      toolName: "run_workflow",
      toolCallId: "call-1",
      args: {},
      argsText: "{}",
      result: { workflow_name: "Brief", status: "completed" },
    } as ToolCallMessagePart),
  ).toBe(1);
});
