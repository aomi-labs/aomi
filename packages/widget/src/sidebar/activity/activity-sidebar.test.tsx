import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FlowArrowIcon, PlanetIcon } from "@/icons/ui-icons";
import { testIds } from "@/test-ids";
import type { CommitView, Event } from "@aomi-labs/client";
import { action, runtime, simulation } from "./test-fixtures";
import { ActivitySidebar } from "./activity-sidebar";
import { TraceAttributionContext } from "@/thread/trace-attribution";
import { ToolStepRow } from "@/thread/working-trace-rows";
import { stepView } from "@/thread/trace-display";

describe("activity signing strip", () => {
  it("keeps Signed neutral until signing and puts rejection in the strip", () => {
    const current = action({
      type: "execute_evm",
      transactions: [
        {
          chain_id: 8453,
          from: "0x123",
          to: "0x456",
          data: "0x",
          label: "Transfer",
          kind: "transfer",
        },
      ],
      simulation: simulation(),
    });
    runtime.pendingActions = [current];
    runtime.events = [current];
    const { rerender } = render(<ActivitySidebar />);
    expect(
      screen.getByTitle("Not yet signed").querySelector(".border-aomi-border"),
    ).not.toBeNull();
    // One network for the whole request: its heading names it, nothing else.
    expect(screen.getAllByText("Base")).toHaveLength(1);
    runtime.pendingActions = [];
    runtime.events = [
      {
        ...current,
        state: "rejected",
        revision: 2,
        result: { status: "rejected", reason: "Request rejected" },
      },
    ];
    rerender(<ActivitySidebar />);
    // A rejected request is finished: it leaves To sign for one History line.
    expect(
      screen.queryByTestId("activity-transaction"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("activity-history-row")).toHaveTextContent(
      "Rejected",
    );
    expect(screen.queryByTestId(testIds.txReview)).not.toBeInTheDocument();
  });
  it("colors Signed blue when the wallet returns a submitted leg", () => {
    const current = action({
      type: "execute_evm",
      transactions: [
        {
          chain_id: 8453,
          from: "0x123",
          to: "0x456",
          data: "0x",
          label: "Transfer",
          kind: "transfer",
        },
      ],
      simulation: simulation(),
    });
    runtime.pendingActions = [];
    runtime.events = [
      {
        ...current,
        state: "completed",
        result: {
          status: "submitted",
          legs: [{ id: "leg_1", status: "submitted", transactionId: "0xhash" }],
        },
      },
    ];
    render(<ActivitySidebar />);
    expect(screen.getByTestId("activity-history-row")).toHaveTextContent(
      "Confirming",
    );
    expect(screen.getByTestId("activity-history-row")).not.toHaveTextContent(
      "submitted",
    );
  });
});

describe("active transaction presentation", () => {
  it("animates unfinished callback preparation and a later wallet request beside a completed transaction", () => {
    const self = action({
      type: "execute_evm",
      transactions: [
        {
          chain_id: 8453,
          from: "0x123",
          to: "0x456",
          data: "0x",
          label: "Completed transfer",
          kind: "transfer",
        },
      ],
      simulation: simulation(),
    });
    const callback = "broadcast-terminal:prepared-pair";
    const event = (sequence: number, turn: string, payload: object) =>
      ({
        event_id: `progress-${sequence}`,
        sequence,
        turn_id: turn,
        occurred_at: sequence,
        ...payload,
      }) as Event;
    const tool = (
      sequence: number,
      turn: string,
      name: string,
      result: object,
    ) =>
      event(sequence, turn, {
        type: "message",
        sender: "agent",
        content: "",
        tool_name: name,
        tool_result: [name, JSON.stringify(result)],
      });
    const events: Event[] = [
      event(1, "turn-1", {
        type: "message",
        sender: "user",
        content: "Transfer then prepare the pair",
      }),
      {
        ...self,
        sequence: 2,
        state: "completed",
        result: {
          status: "submitted",
          legs: [{ id: "leg_1", status: "submitted", transactionId: "0xhash" }],
        },
      },
      tool(3, "turn-1", "evm_commit_txs", {
        commits: [
          {
            commit_id: "completed-commit",
            batch: { batch_id: "prepared-pair" },
          },
        ],
      }),
      event(4, "turn-1", { type: "turn_state_changed", state: "complete" }),
      event(5, callback, { type: "turn_state_changed", state: "processing" }),
      tool(6, callback, "evm_stage_tx", {
        pending_tx_id: 2,
        current_lifecycle: "queued",
        chain_id: 8453,
        label: "Approve USDC",
        kind: "approval",
      }),
      tool(7, callback, "evm_stage_tx", {
        pending_tx_id: 3,
        current_lifecycle: "queued",
        chain_id: 8453,
        label: "Supply USDC",
        kind: "supply",
      }),
    ];
    runtime.events = events;
    runtime.isRunning = true;
    const { rerender } = render(<ActivitySidebar />);
    const card = (label: string) =>
      screen
        .getByTitle(label)
        .closest(
          '[data-testid="activity-transaction"], [data-testid="activity-history-row"]',
        )!;
    expect(
      card("Completed transfer").querySelector("[data-active-phase]"),
    ).toBeNull();
    expect(
      card("Approve USDC").querySelector('[title="Stage"] [data-active-phase]'),
    ).not.toBeNull();
    expect(
      card("Supply USDC").querySelector('[title="Stage"] [data-active-phase]'),
    ).not.toBeNull();
    runtime.events = [
      ...events,
      tool(8, callback, "evm_simulate", {
        resolved_ids: [2, 3],
        simulation: { batch_success: true },
      }),
    ];
    rerender(<ActivitySidebar />);
    expect(
      card("Approve USDC").querySelector(
        '[title="Simulate"] [data-active-phase]',
      ),
    ).not.toBeNull();
    expect(
      card("Supply USDC").querySelector(
        '[title="Simulate"] [data-active-phase]',
      ),
    ).not.toBeNull();
    runtime.isRunning = false;
    runtime.events = [
      ...runtime.events,
      event(9, callback, { type: "turn_state_changed", state: "complete" }),
    ];
    rerender(<ActivitySidebar />);
    expect(
      card("Approve USDC").querySelector("[data-active-phase]"),
    ).not.toBeNull();
    expect(
      card("Supply USDC").querySelector("[data-active-phase]"),
    ).not.toBeNull();

    // A later explicit confirmation admits the same staged sources. Their
    // origin remains the callback, but the new durable wallet request is live.
    runtime.events = [
      ...runtime.events,
      event(10, "confirm-turn", {
        type: "message",
        sender: "user",
        content: "Commit that prepared pair",
      }),
      event(11, "confirm-turn", {
        type: "turn_state_changed",
        state: "processing",
      }),
    ];
    runtime.commits = [2, 3].map((id, index) => ({
      commit_id: `new-commit-${id}`,
      thread_id: "thread-1",
      stage_id: `evm:${id}`,
      chain_family: "evm",
      chain_ref: "8453",
      state: "needs_signature",
      version: 1,
      created_at: 1,
      updated_at: 1,
      metadata: {},
      action: null,
      review: null,
      wallet_attempt: null,
      batch: {
        batch_id: "new-pair",
        index,
        ordered_commit_ids: ["new-commit-2", "new-commit-3"],
        ordered_stage_ids: ["evm:2", "evm:3"],
        sources: [
          {
            thread_id: "thread-1",
            chain_family: "evm",
            chain_ref: "8453",
            stage_id: `evm:${id}`,
            source_id: id,
          },
        ],
        review_digest: "review",
        predecessor_commit_id: index ? "new-commit-2" : null,
      },
    })) as unknown as CommitView[];
    runtime.isRunning = true;
    rerender(<ActivitySidebar />);
    expect(
      card("Approve USDC").querySelector(
        '[title="Commit"] [data-active-phase]',
      ),
    ).not.toBeNull();
    expect(
      card("Supply USDC").querySelector('[title="Commit"] [data-active-phase]'),
    ).not.toBeNull();
    runtime.commitController = {
      review: () => undefined,
      submissionPhase: () => "awaiting_wallet",
    } as unknown as typeof runtime.commitController;
    rerender(<ActivitySidebar />);
    expect(
      card("Approve USDC").querySelector(
        '[title="Not yet signed"] [data-active-phase]',
      ),
    ).not.toBeNull();
    expect(
      card("Completed transfer").querySelector("[data-active-phase]"),
    ).toBeNull();
    runtime.commitController = undefined;
    runtime.commits = runtime.commits.map((commit) => ({
      ...commit,
      state: "confirmed",
    }));
    runtime.isRunning = false;
    rerender(<ActivitySidebar />);
    expect(
      card("Approve USDC").querySelector("[data-active-phase]"),
    ).toBeNull();
    expect(card("Supply USDC").querySelector("[data-active-phase]")).toBeNull();
  });

  it("moves animation to signing, then stops for completed work", () => {
    const current = action({
      type: "execute_evm",
      transactions: [
        {
          chain_id: 8453,
          from: "0x123",
          to: "0x456",
          data: "0x",
          label: "Transfer",
          kind: "transfer",
        },
      ],
      simulation: simulation(),
    });
    runtime.events = [current];
    runtime.pendingActions = [current];
    const { rerender } = render(<ActivitySidebar />);
    expect(
      screen.getByTitle("Commit").querySelector("[data-active-phase]"),
    ).toHaveClass("animate-phase-sweep");
    expect(
      screen
        .getByTestId("activity-transaction")
        .querySelector("details, summary, pre"),
    ).toBeNull();
    runtime.actionAttempts.set(current.id, { state: "executing" });
    rerender(<ActivitySidebar />);
    expect(
      screen.getByTitle("Not yet signed").querySelector("[data-active-phase]"),
    ).toHaveClass("animate-pulse");
    runtime.actionAttempts.clear();
    runtime.pendingActions = [];
    runtime.events = [
      {
        ...current,
        state: "completed",
        result: {
          status: "submitted",
          legs: [{ id: "leg_1", status: "submitted", transactionId: "0xhash" }],
        },
      },
    ];
    rerender(<ActivitySidebar />);
    expect(
      screen
        .getByTestId(/^activity-(transaction|history-row)$/)
        .querySelector("[data-active-phase]"),
    ).toBeNull();
  });
  it("keeps an unfinished request animated when a newer turn begins", () => {
    const current = action({
      type: "execute_evm",
      transactions: [
        {
          chain_id: 8453,
          from: "0x123",
          to: "0x456",
          data: "0x",
          label: "Transfer",
          kind: "transfer",
        },
      ],
      simulation: simulation(),
    });
    runtime.pendingActions = [current];
    runtime.isRunning = true;
    runtime.events = [
      current,
      {
        type: "message",
        event_id: "new",
        sequence: 2,
        turn_id: "new-turn",
        occurred_at: 2,
        sender: "user",
        content: "New request",
      },
    ];
    render(<ActivitySidebar />);
    expect(
      screen
        .getByTestId("activity-transaction")
        .querySelector("[data-active-phase]"),
    ).not.toBeNull();
  });
  it("stops animating staged work that never got a commit once a newer turn begins", () => {
    const user = (sequence: number, turn: string) =>
      ({
        type: "message",
        event_id: `user-${sequence}`,
        sequence,
        turn_id: turn,
        occurred_at: sequence,
        sender: "user",
        content: "Request",
      }) as Event;
    const staged = {
      type: "message",
      event_id: "stage",
      sequence: 2,
      turn_id: "turn-1",
      occurred_at: 2,
      sender: "agent",
      content: "",
      tool_name: "evm_stage_tx",
      tool_result: [
        "evm_stage_tx",
        JSON.stringify({
          pending_tx_id: 1,
          current_lifecycle: "queued",
          chain_id: 8453,
          label: "Old transfer",
          kind: "transfer",
        }),
      ],
    } as Event;
    runtime.pendingActions = [];
    runtime.commits = [];
    runtime.commitController = undefined;
    runtime.isRunning = false;
    runtime.events = [user(1, "turn-1"), staged];
    const { rerender } = render(<ActivitySidebar />);
    expect(screen.getByRole("heading", { name: "Working" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "To sign" })).toBeNull();
    const card = () =>
      screen.getByTestId(/^activity-(transaction|history-row)$/);
    expect(card().querySelector("[data-active-phase]")).not.toBeNull();
    expect(card()).toHaveAttribute("data-pending", "true");
    runtime.events = [user(1, "turn-1"), staged, user(3, "turn-2")];
    rerender(<ActivitySidebar />);
    expect(card().querySelector("[data-active-phase]")).toBeNull();
    expect(card()).not.toHaveAttribute("data-pending");
  });
  it("uses Library skill display labels", () => {
    runtime.pendingActions = [];
    runtime.events = [
      {
        type: "message",
        event_id: "skill",
        sequence: 1,
        turn_id: "turn-1",
        occurred_at: 1,
        sender: "agent",
        content: "",
        tool_result: [
          "activate_package",
          JSON.stringify({ activated: ["aave"] }),
        ],
      },
    ];
    const { container } = render(<ActivitySidebar />);
    expect(screen.getByText("Aave")).toBeInTheDocument();
    expect(screen.queryByText("aave")).not.toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: "Packages" });
    const content = container.querySelector(
      '[data-activity-group-content="Packages"]',
    );
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(content).toHaveClass("grid-rows-[1fr]", "opacity-100");
    // Folded, the logos stand in for the chips.
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(content).toHaveClass("grid-rows-[0fr]", "opacity-0");
    expect(content).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("img", { name: "Aave" })).toBeInTheDocument();
    expect(screen.getByText("Aave")).toBeInTheDocument();
  });

  it("lists one chip per package, counting packages rather than skills", () => {
    runtime.pendingActions = [];
    runtime.events = [
      {
        type: "message",
        event_id: "packages",
        sequence: 1,
        turn_id: "turn-1",
        occurred_at: 1,
        sender: "agent",
        content: "",
        tool_result: [
          "activate_package",
          JSON.stringify({
            activated: [
              "aomi/defillama/prices",
              "aomi/defillama/protocols",
              "common_erc20",
            ],
          }),
        ],
      },
    ];
    render(<ActivitySidebar />);
    const group = screen.getByRole("region", { name: "Packages" });
    expect(
      within(group).getByRole("heading", { name: "Packages" }).nextSibling,
    ).toHaveTextContent("2");
    expect(
      [...group.querySelectorAll("[title]")].map((chip) => [
        chip.textContent,
        chip.getAttribute("title"),
      ]),
    ).toEqual([
      ["DefiLlama", "DefiLlama"],
      ["ERC20", "ERC20"],
    ]);
  });

  it("shows a child activation live and on replay even when its preview is clipped", () => {
    runtime.pendingActions = [];
    const child: Event = {
      type: "task_activity",
      kind: "tool_call",
      event_id: "activation",
      sequence: 2,
      turn_id: "turn-1",
      occurred_at: 2,
      call_id: "call",
      agent_id: "child",
      child_seq: 1,
      tool_name: "activate_package",
      args: { ids: ["aomi/aave", "refused"] },
      result_preview: '{"activated":["aomi/aave"],"active":[…',
      display: {
        title: {
          source: "host",
          running: "Activating package",
          done: "Activated package",
        },
        tier: 1,
        icon: "glyph:package",
        chips: [{ kind: "text", icon: "package:aomi/aave", label: "Aave" }],
      },
    };
    runtime.events = [];
    const view = render(<ActivitySidebar />);
    runtime.events = [child];
    view.rerender(<ActivitySidebar />);
    const packages = () =>
      within(screen.getByRole("region", { name: "Packages" }));
    expect(packages().getByTitle("Aave")).toBeInTheDocument();
    view.unmount();
    render(<ActivitySidebar />);
    expect(packages().getByTitle("Aave")).toBeInTheDocument();
    expect(packages().queryByText("refused")).toBeNull();
  });

  it("draws a package with the Library's icon in the sidebar and the trace", () => {
    const result = { activated: ["aomi/hoodit/portfolio", "lifi_swap"] };
    runtime.events = [
      {
        type: "message",
        event_id: "packages",
        sequence: 1,
        turn_id: "turn-1",
        occurred_at: 1,
        sender: "agent",
        content: "",
        tool_result: ["activate_package", JSON.stringify(result)],
      },
    ];
    const HooditMark = ({ className }: { className?: string }) => (
      <svg data-testid="hoodit-mark" className={className} />
    );
    const attribution = {
      packages: [{ id: "aomi/hoodit", label: "Hoodit", Icon: HooditMark }],
    };
    const { container } = render(
      <TraceAttributionContext.Provider value={attribution}>
        <ActivitySidebar />
        <ToolStepRow
          view={stepView(
            "activate_package",
            {
              icon: "glyph:package",
              title: {
                running: "Activating Hoodit",
                done: "Activated Hoodit",
                source: "host",
              },
              tier: 4,
              quiet: true,
              chips: [
                { kind: "text", icon: "package:aomi/hoodit", label: "Hoodit" },
              ],
            },
            true,
          )}
          active={false}
          animate={false}
        />
      </TraceAttributionContext.Provider>,
    );
    const sidebarBadge = container.querySelector(
      '[data-activity-group-content="Packages"] [title="Hoodit"]',
    );
    expect(sidebarBadge).toHaveTextContent("Hoodit");
    expect(
      sidebarBadge?.querySelector('[data-testid="hoodit-mark"]'),
    ).not.toBeNull();
    // The row leads with the package glyph; the Library icon is in its chip.
    const row = screen
      .getByText("Activated Hoodit")
      .closest(".aui-working-step")!;
    expect(
      row.querySelector('[data-chip="text"] [data-testid="hoodit-mark"]'),
    ).not.toBeNull();
    expect(screen.getByTitle("LI.FI")).toHaveTextContent("LI.FI");
  });

  it.each(["completed", "failed"])("renders a %s subagent", (status) => {
    runtime.pendingActions = [];
    runtime.events = [
      {
        agent: "aomi/research",
        type: "task_started",
        event_id: "task-started",
        sequence: 1,
        turn_id: "turn-1",
        occurred_at: 1,
        call_id: "call-1",
        agent_id: "agent-1",
        label: "ETH price",
        resumed: false,
      },
      {
        agent: "aomi/research",
        type: "task_phase",
        event_id: "task-phase",
        sequence: 2,
        turn_id: "turn-1",
        occurred_at: 2,
        call_id: "call-1",
        agent_id: "agent-1",
        phase: "task_completed",
        elapsed_ms: 100,
        observed_at_ms: 2,
      },
      {
        type: "task_activity",
        event_id: "task-tool",
        sequence: 3,
        turn_id: "turn-1",
        occurred_at: 3,
        call_id: "call-1",
        agent_id: "agent-1",
        child_seq: 1,
        kind: "tool_call",
        tool_name: "brave_search",
        args: {},
        result_preview: "search result",
      },
      {
        type: "task_completed",
        event_id: "task-completed",
        sequence: 4,
        turn_id: "turn-1",
        occurred_at: 4,
        call_id: "call-1",
        agent_id: "agent-1",
        status,
        message:
          status === "completed"
            ? "ETH spot price: **$2,502.20 USD**"
            : "Eyre: execution_budget_exhausted: allowance reached",
        staged_count: 0,
        steps: 1,
        duration_ms: 100,
      },
    ] as Event[];

    const { container } = render(<ActivitySidebar />);
    expect(
      screen.getByRole("status", {
        name: status === "failed" ? "Failed" : "Done",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Done")).not.toBeInTheDocument();
    expect(screen.queryByText("task_completed")).not.toBeInTheDocument();
    expect(screen.queryByText("brave search")).not.toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: /ETH price/ });
    const content = container.querySelector(
      '[data-subagent-content="agent-1"]',
    );
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(content).toHaveClass("grid-rows-[0fr]", "opacity-0");

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(content).toHaveClass("grid-rows-[1fr]", "opacity-100");
    if (status === "failed") {
      expect(
        screen.getByText(
          "This task stopped when the request reached its allowance.",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/execution_budget_exhausted/)).toBeNull();
    } else {
      expect(screen.getByText("$2,502.20 USD").tagName).toBe("STRONG");
    }
    expect(screen.queryByText(/\*\*\$2,502/)).not.toBeInTheDocument();
  });

  it("groups live workflows separately from subagents even when they share an agent", () => {
    runtime.pendingActions = [];
    const start = {
      agent: "aomi/main",
      type: "task_started",
      event_id: "start",
      sequence: 1,
      turn_id: "turn-1",
      occurred_at: 1,
      call_id: "call-1",
      agent_id: "child",
      label: "Brief",
      tool_name: "run_workflow",
      resumed: false,
    } as const;
    runtime.events = [
      start,
      {
        ...start,
        type: "task_activity",
        kind: "code",
        parent_tool: "run_code",
        tool_name: "evm_call",
        child_seq: 0,
        step_index: 0,
        agent_id: "code:old",
        event_id: "old",
        call_id: "old",
        sequence: 2,
      },
    ];
    const { rerender } = render(<ActivitySidebar />);
    expect(screen.queryByRole("button", { name: "Subagents" })).toBeNull();
    const workflows = within(screen.getByRole("region", { name: "Workflows" }));
    const arrow = render(<FlowArrowIcon />).container.querySelector("svg")!;
    expect(
      workflows.getByRole("button", { name: /Brief/ }).querySelector("svg")
        ?.innerHTML,
    ).toBe(arrow.innerHTML);
    runtime.events = [
      start,
      {
        ...start,
        tool_name: "task",
        call_id: "call-2",
        event_id: "start-2",
        sequence: 2,
        agent_id: "other",
        label: "Research",
      },
    ];
    rerender(<ActivitySidebar />);
    const agents = within(screen.getByRole("region", { name: "Subagents" }));
    expect(agents.queryByText("Brief")).toBeNull();
    const planet = render(<PlanetIcon />).container.querySelector("svg")!;
    expect(
      agents.getByRole("button", { name: /Research/ }).querySelector("svg")
        ?.innerHTML,
    ).toBe(planet.innerHTML);
    fireEvent.click(screen.getByRole("button", { name: "Workflows" }));
    expect(workflows.getByText("1 working")).toBeInTheDocument();
    expect(agents.getByRole("status", { name: "Working" })).toBeInTheDocument();
  });

  it("shows a spinner instead of Working text for an active subagent", () => {
    runtime.pendingActions = [];
    runtime.events = [
      {
        agent: "aomi/research",
        type: "task_started",
        event_id: "task-started",
        sequence: 1,
        turn_id: "turn-1",
        occurred_at: 1,
        call_id: "call-1",
        agent_id: "agent-1",
        label: "ETH price",
        resumed: false,
      },
    ] as Event[];

    render(<ActivitySidebar />);
    // Open, each row has a spinner; folded, the line says how many work.
    expect(screen.getByRole("status", { name: "Working" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Subagents" }));
    expect(screen.getByText("1 working")).toBeInTheDocument();
    expect(screen.queryByText("Working")).not.toBeInTheDocument();
  });
});

describe("unified live transaction review", () => {
  beforeEach(() => {
    runtime.events = [];
    runtime.pendingActions = [];
    runtime.commits = [];
    runtime.actionAttempts.clear();
    runtime.isRunning = false;
    runtime.executeAction.mockReset().mockResolvedValue(undefined);
    runtime.rejectAction.mockReset().mockResolvedValue(undefined);
  });
  afterEach(cleanup);
  it("shows delivery only for the matching bridge leg and preserves verified receipts on replay", () => {
    const hash = `0x${"ab".repeat(32)}`;
    const destination = `0x${"cd".repeat(32)}`;
    const tool = (
      sequence: number,
      tool_name: string,
      result: unknown,
    ): Event => ({
      type: "tool_complete",
      event_id: String(sequence),
      id: String(sequence),
      turn_id: "turn",
      sequence,
      occurred_at: sequence,
      tool_name,
      result,
    });
    runtime.events = [
      tool(1, "bridge_prepare", {
        staged: [
          {
            pending_tx_id: 2,
            chain_id: 8453,
            current_lifecycle: "queued",
            kind: "bridge",
            label: "Bridge USDC",
          },
        ],
      }),
    ];
    runtime.commits = [
      {
        version: 1,
        commit_id: "bridge",
        thread_id: "thread-1",
        stage_id: "evm:2",
        chain_family: "evm",
        chain_ref: "8453",
        signer: "0x123",
        broadcaster: "wallet",
        state: "confirmed",
        transaction_id: hash,
        failure_code: null,
        batch: null,
        review: null,
        wallet_attempt: null,
        action: null,
      },
    ];
    const receipt = {
      commit_id: "bridge",
      source_tx_id: "2",
      source_tx_hash: hash,
      source_chain_id: 8453,
      destination_chain_id: 42161,
      state: "completed",
      destination_available: true,
      observed_receipt: {
        tx_hash: destination,
        amount_raw: "1500000",
        token: { decimals: 6, symbol: "USDC" },
      },
    };
    const view = render(<ActivitySidebar />);
    expect(screen.getByText("Source confirmed").closest("a")?.href).toContain(
      hash,
    );
    expect(screen.getByText("Delivery unverified")).toBeInTheDocument();
    const update = (...results: unknown[]) => {
      runtime.events = [
        ...runtime.events,
        ...results.map((result, i) =>
          tool(runtime.events.length + i + 1, "bridge_status", result),
        ),
      ];
      view.rerender(<ActivitySidebar />);
    };
    update(
      { ...receipt, source_tx_id: "1" },
      { ...receipt, commit_id: "other" },
      { ...receipt, source_chain_id: 1 },
      { ...receipt, source_tx_hash: destination },
      { ...receipt, destination_available: false },
    );
    expect(screen.getByText("Delivery unknown")).toBeInTheDocument();
    update({ ...receipt, state: "pending" });
    expect(screen.getByText("In transit")).toBeInTheDocument();
    update(receipt, { ...receipt, state: "pending" });
    expect(
      screen.getByText(/Destination received · 1.5 USDC/).closest("a")?.href,
    ).toContain(destination);
  });

  function transfer(id: string) {
    return {
      ...action({
        type: "execute_evm",
        transactions: [
          {
            chain_id: 8453,
            from: "0x123",
            to: "0x456",
            data: "0x",
            label: `Send ${id}`,
            kind: "transfer",
          },
        ],
        simulation: simulation(),
      }),
      id,
    };
  }
  it("reviews only the head request once and advances to the next request", async () => {
    const first = transfer("first"),
      second = transfer("second");
    runtime.pendingActions = [first, second];
    runtime.events = [first, second];
    const { rerender } = render(<ActivitySidebar />);
    expect(screen.getAllByText("Send first")).toHaveLength(1);
    const cards = screen.getAllByTestId("activity-transaction");
    expect(cards[0]).toHaveTextContent("Send first");
    expect(cards[1]).toHaveTextContent("Send second");
    expect(screen.queryByTestId("transaction-step")).not.toBeInTheDocument();
    // To sign starts open while a request waits; it can still be folded.
    expect(
      screen.getByRole("heading", { name: "To sign" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^To sign/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(
      screen.queryByText(/Wallet request: 1 transaction/),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send transaction" }));
    await waitFor(() =>
      expect(runtime.executeAction).toHaveBeenCalledWith("first"),
    );
    runtime.pendingActions = [second];
    runtime.events = [
      {
        ...first,
        state: "rejected",
        result: { status: "rejected", reason: "No" },
      },
      second,
    ];
    rerender(<ActivitySidebar />);
    expect(screen.getByTestId(testIds.txReview)).toHaveAttribute(
      "data-action-id",
      "second",
    );
    expect(screen.getAllByTestId("activity-transaction")).toHaveLength(1);
    expect(screen.getByTestId("activity-history-row")).toHaveTextContent(
      "Send first",
    );
  });
  it("keeps a failed durable request rejectable without offering signing", async () => {
    const failed = transfer("failed");
    if (failed.request.type !== "execute_evm") throw new Error("fixture");
    failed.request.simulation.status = "failed";
    runtime.pendingActions = [failed];
    runtime.events = [failed];
    render(<ActivitySidebar />);
    expect(
      screen.queryByRole("button", { name: /Send/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^To sign/ })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    await waitFor(() =>
      expect(runtime.rejectAction).toHaveBeenCalledWith(
        "failed",
        "Request rejected",
      ),
    );
  });
  it("retains completed transactions across newer turns in the unified list", () => {
    const past = { ...transfer("past"), state: "completed" as const };
    runtime.events = [
      past,
      {
        type: "message",
        event_id: "new-message",
        turn_id: "new-turn",
        sequence: 3,
        occurred_at: 3,
        sender: "user",
        content: "Hello",
      } as Event,
    ];
    render(<ActivitySidebar />);
    expect(screen.queryByText("Past transactions")).not.toBeInTheDocument();
    // Nothing waits, so there is no To sign line; History starts open.
    expect(
      screen.queryByRole("heading", { name: "To sign" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "History" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(
      screen.getByRole("heading", { name: "History" }).nextElementSibling,
    ).toHaveTextContent("1");
    expect(screen.getByText("Send past")).toBeInTheDocument();
    expect(screen.queryByTestId(testIds.txReview)).not.toBeInTheDocument();
  });
  it("orders mixed transaction history newest first without duplicates", () => {
    const older = {
      ...transfer("older"),
      sequence: 1,
      state: "completed" as const,
    };
    const newest = { ...transfer("newest"), sequence: 9 };
    const middle = {
      ...transfer("middle"),
      sequence: 5,
      state: "rejected" as const,
    };
    runtime.events = [middle, newest, older];
    runtime.pendingActions = [newest];
    render(<ActivitySidebar />);
    // The pending one waits in To sign; History lists the rest newest first.
    expect(screen.getAllByTestId("activity-transaction")).toHaveLength(1);
    expect(screen.getByTestId("activity-transaction")).toHaveTextContent(
      "Send newest",
    );
    const rows = screen.getAllByTestId("activity-history-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Send middle");
    expect(rows[0]).toHaveTextContent("Rejected");
    expect(rows[1]).toHaveTextContent("Send older");
    expect(screen.queryByText("Past transactions")).not.toBeInTheDocument();
  });
  it("keeps an older batch behind newer work after a result revision", () => {
    const older = { ...transfer("older"), sequence: 2 };
    const newer = { ...transfer("newer"), sequence: 5 };
    runtime.events = [
      older,
      newer,
      { ...older, sequence: 8, revision: 2, state: "completed" },
    ];
    runtime.pendingActions = [newer];

    render(<ActivitySidebar />);
    expect(screen.getByTestId("activity-transaction")).toHaveTextContent(
      "Send newer",
    );
    expect(screen.getByTestId("activity-history-row")).toHaveTextContent(
      "Send older",
    );
  });
  it("shows a signing batch in execution order", () => {
    const requestTransactions = [
      "Redeem all Morpho shares",
      "Approve main Spoke to spend USDC",
      "Aave V4 supply on the main Spoke",
    ].map((label, index) => ({
      chain_id: 5042,
      from: "0x123",
      to: `0x${index + 1}`,
      data: "0x",
      label,
      kind: "transaction",
    }));
    const batch = action({
      type: "execute_evm",
      transactions: requestTransactions,
      simulation: simulation(),
    });
    batch.sequence = 4;
    const staged = requestTransactions.map(
      (tx, index) =>
        ({
          type: "message",
          event_id: `stage-${index + 1}`,
          sequence: index + 1,
          turn_id: batch.turn_id,
          occurred_at: index + 1,
          sender: "agent",
          content: "",
          tool_name: "evm_stage_tx",
          tool_result: [
            "evm_stage_tx",
            JSON.stringify({
              ...tx,
              pending_tx_id: index + 1,
              current_lifecycle: "queued",
            }),
          ],
        }) as Event,
    );
    runtime.events = [...staged, batch];
    runtime.pendingActions = [batch];

    const view = render(<ActivitySidebar />);

    const labels = () =>
      screen
        .getAllByTestId(/^activity-(transaction|history-row)$/)
        .map((row) => row.querySelector("[title]")?.getAttribute("title"));
    const expected = [
      "Redeem all Morpho shares",
      "Approve main Spoke to spend USDC",
      "Aave V4 supply on the main Spoke",
    ];
    expect(labels()).toEqual(expected);

    runtime.events = staged;
    runtime.pendingActions = [];
    runtime.commits = requestTransactions.map(
      (_, index): CommitView => ({
        version: 1,
        commit_id: `commit-${index + 1}`,
        thread_id: "thread-1",
        stage_id: `evm:${index + 1}`,
        chain_family: "evm",
        chain_ref: "5042",
        signer: "0x123",
        broadcaster: "wallet",
        state: "confirmed",
        transaction_id: `0x${index + 1}`,
        failure_code: null,
        batch: {
          batch_id: "batch-1",
          index,
          ordered_stage_ids: requestTransactions.map((_, i) => `evm:${i + 1}`),
          ordered_commit_ids: requestTransactions.map(
            (_, i) => `commit-${i + 1}`,
          ),
          sources: [
            {
              thread_id: "thread-1",
              chain_family: "evm",
              chain_ref: "5042",
              stage_id: `evm:${index + 1}`,
              source_id: index + 1,
            },
          ],
          predecessor_commit_id: index === 0 ? null : `commit-${index}`,
          review_digest: "review",
        },
        review: null,
        wallet_attempt: null,
        action: null,
      }),
    );
    view.rerender(<ActivitySidebar />);
    expect(labels()).toEqual(expected);
    // Confirmed, the batch moves to History, one line each.
    expect(screen.getAllByText("Confirmed")).toHaveLength(3);

    runtime.commits = runtime.commits.map((commit, index) =>
      index === 0
        ? {
            ...commit,
            continuation: {
              version: 1 as const,
              state: "assistant_recovery_required" as const,
              attempts: 2,
              reason_code: "effect_reconciliation_required" as const,
            },
          }
        : commit,
    );
    view.rerender(<ActivitySidebar />);
    expect(
      screen.queryByText(
        "Redeem all Morpho shares: Assistant response needs recovery",
      ),
    ).not.toBeInTheDocument();
    // Confirmed, the batch moves to History, one line each.
    expect(screen.getAllByText("Confirmed")).toHaveLength(3);

    runtime.commits = runtime.commits.map((commit, index) => ({
      ...commit,
      batch: commit.batch && { ...commit.batch, index: [2, 0, 1][index] },
    }));
    view.rerender(<ActivitySidebar />);
    expect(labels()).toEqual([expected[1], expected[2], expected[0]]);
    runtime.commits = runtime.commits.map((commit) =>
      commit.continuation
        ? {
            ...commit,
            continuation: {
              ...commit.continuation,
              state: "completed" as const,
            },
          }
        : commit,
    );
    view.rerender(<ActivitySidebar />);
    expect(screen.queryByText(/Assistant response needs recovery/)).toBeNull();
  });
  it("keeps a batch in To sign until finished and previews its receipts in History", async () => {
    const commit = (index: number, state: string) =>
      ({
        version: 1,
        commit_id: `commit-${index}`,
        thread_id: "thread-1",
        stage_id: `evm:${index}`,
        chain_family: "evm",
        chain_ref: "8453",
        signer: "0x123",
        broadcaster: "wallet",
        state,
        transaction_id:
          state === "confirmed" ? "0x" + String(index).repeat(64) : null,
        failure_code: null,
        metadata: {},
        batch: {
          batch_id: "swap",
          index: index - 1,
          ordered_stage_ids: ["evm:1", "evm:2"],
          ordered_commit_ids: ["commit-1", "commit-2"],
          sources: [
            {
              thread_id: "thread-1",
              chain_family: "evm",
              chain_ref: "8453",
              stage_id: `evm:${index}`,
              source_id: index,
            },
          ],
          predecessor_commit_id: index === 1 ? null : "commit-1",
          review_digest: "review",
        },
        review: null,
        wallet_attempt: null,
        action: null,
      }) as unknown as CommitView;
    runtime.events = ["Approve USDC", "Swap USDC to ETH"].map(
      (label, index) =>
        ({
          type: "message",
          event_id: `stage-${index + 1}`,
          sequence: index + 1,
          turn_id: "turn-1",
          occurred_at: index + 1,
          sender: "agent",
          content: "",
          tool_name: "evm_stage_tx",
          tool_result: [
            "evm_stage_tx",
            JSON.stringify({
              pending_tx_id: index + 1,
              current_lifecycle: "queued",
              chain_id: 8453,
              label,
              kind: index ? "swap" : "approval",
            }),
          ],
        }) as Event,
    );
    runtime.commits = [commit(1, "confirmed"), commit(2, "needs_signature")];
    const view = render(<ActivitySidebar />);
    // The first part is signed and confirmed, but its partner still waits.
    expect(screen.getAllByTestId("activity-transaction")).toHaveLength(2);
    expect(screen.queryByTestId("activity-history-row")).toBeNull();
    const url = "https://basescan.org/tx/0x" + "1".repeat(64);
    runtime.events = [
      ...runtime.events,
      {
        type: "tool_complete",
        tool_name: "evm_commit_txs",
        id: "callback",
        event_id: "approval",
        sequence: 3,
        occurred_at: 3,
        turn_id: "turn-1",
        result: {
          transaction_url: url,
          commit_id: "commit-1",
          status: "success",
          chain_ref: "8453",
          effects: {
            approvals: [{ asset: "0x" + "7".repeat(40), amount: "22" }],
          },
        },
      } as Event,
    ];
    runtime.commits = [commit(1, "confirmed"), commit(2, "confirmed")];
    view.rerender(<ActivitySidebar />);
    expect(screen.getAllByTestId("activity-history-row")).toHaveLength(2);
    const link = screen.getByRole("link", { name: /Approve USDC/ });
    expect(link).toHaveAttribute("href", url);
    fireEvent.pointerEnter(link, { pointerType: "mouse" });
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      "Token approval",
    );
  });
  it("expands the shared list and distinguishes pending from finalized without Review labels", () => {
    const items = Array.from({ length: 5 }, (_, i) => ({
      ...transfer(`item-${i}`),
      sequence: i + 1,
      state: i === 4 ? ("pending" as const) : ("completed" as const),
    }));
    runtime.events = items;
    runtime.pendingActions = [items[4]];
    render(<ActivitySidebar />);
    expect(
      screen.queryByText("Review", { exact: true }),
    ).not.toBeInTheDocument();
    // The pending one is in the To sign well; finished ones are
    // History lines, three shown, then "Show all".
    expect(screen.getAllByTestId("activity-transaction")).toHaveLength(1);
    expect(
      screen.getByRole("region", {
        name: "Transactions to sign, in signing order",
      }),
    ).toHaveClass("bg-aomi-well");
    expect(screen.getAllByTestId("activity-history-row")).toHaveLength(3);
    const expand = screen.getByRole("button", {
      name: "Show all 4 transactions",
    });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(expand);
    const less = screen.getByRole("button", {
      name: "Show fewer transactions",
    });
    expect(less).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByTestId("activity-history-row")).toHaveLength(4);
    fireEvent.click(less);
    expect(
      screen.getByRole("button", { name: "Show all 4 transactions" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(runtime.executeAction).not.toHaveBeenCalled();
  });
});

describe("phone-width activity sheet", () => {
  beforeEach(() => {
    runtime.events = [];
    runtime.pendingActions = [];
    runtime.commits = [];
    runtime.actionAttempts.clear();
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(max-width: 639px)",
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("reviews a pending request in a bottom sheet with the desktop card and review", () => {
    const current = action({
      type: "execute_evm",
      transactions: [
        {
          chain_id: 8453,
          from: "0x123",
          to: "0x456",
          data: "0x",
          label: "Transfer",
          kind: "transfer",
        },
      ],
      simulation: simulation(),
    });
    runtime.pendingActions = [current];
    runtime.events = [current];
    render(<ActivitySidebar />);
    const sheet = screen.getByRole("dialog", { name: "Review transaction" });
    expect(sheet).toContainElement(screen.getByTestId("activity-transaction"));
    expect(sheet).toContainElement(screen.getByTestId(testIds.txReview));
    expect(screen.getByTitle("Not yet signed")).toBeInTheDocument();
    expect(screen.getByText("Simulation passed")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Packages" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("complementary", { name: "Chat activity" }),
    ).not.toBeInTheDocument();
  });

  it("holds focus in the sheet and returns it to the opener on close", () => {
    const current = action({
      type: "execute_evm",
      transactions: [
        {
          chain_id: 8453,
          from: "0x123",
          to: "0x456",
          data: "0x",
          label: "Transfer",
          kind: "transfer",
        },
      ],
      simulation: simulation(),
    });
    runtime.pendingActions = [current];
    runtime.events = [current];
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const { unmount } = render(
      <div>
        <button type="button">Chat control</button>
        <ActivitySidebar />
      </div>,
    );
    const sheet = screen.getByRole("dialog", { name: "Review transaction" });
    expect(sheet).toHaveFocus();
    expect(screen.getByRole("button", { name: "Chat control" }).inert).toBe(
      true,
    );

    const close = screen.getByRole("button", { name: "Close" });
    close.focus();
    fireEvent.keyDown(sheet, { key: "Tab", shiftKey: true });
    expect(sheet.contains(document.activeElement)).toBe(true);

    unmount();
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it("excludes user_input actions from ActivitySidebar auto-open and To sign", () => {
    const promptAction = action({
      type: "user_input",
      call_id: "call-opt-1",
      kind: "options",
      prompt: "Pick route",
      multi_select: false,
      options: [{ id: "best", label: "Best price" }],
    });
    runtime.pendingActions = [promptAction];
    runtime.events = [promptAction];

    render(<ActivitySidebar />);
    expect(
      screen.queryByRole("heading", { name: "To sign" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId(testIds.txReview)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", { name: "Review transaction" }),
    ).not.toBeInTheDocument();
  });
});
