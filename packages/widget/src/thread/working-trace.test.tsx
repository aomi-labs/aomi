import { act, fireEvent, render, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolCallMessagePart } from "@assistant-ui/react";

import {
  type CommitView,
  type Event,
  type Display,
  type DisplayChip,
} from "@aomi-labs/client";
import type { TaskRunState } from "@aomi-labs/react";
import { ChatViewContext } from "../../../react/src/state/use-chat-view";
import { createChatViewStore } from "../../../react/src/state/chat-view-store";
import { ClockIcon } from "@/icons/ui-icons";
import { hasIcon } from "@/test/icon-glyph";

vi.mock("./markdown-text", async () => {
  const { useMessagePartText } = await vi.importActual<
    typeof import("@assistant-ui/react")
  >("@assistant-ui/react");
  return {
    MarkdownText: () => {
      const part = useMessagePartText();
      return (
        <span data-testid="rendered-text" data-status={part.status.type}>
          {part.text}
        </span>
      );
    },
  };
});

import {
  activeWorkDurationMs,
  RenderedText,
  WorkingTrace,
} from "./working-trace";
import { buildTraceItems, type StepView } from "@aomi-labs/client/trace";
import { TraceAttributionContext } from "./trace-attribution";
import { ToolStepRow } from "./working-trace-rows";
import { ToolChipView } from "./tool-chip";
import {
  amount,
  BASE,
  chain,
  count,
  step,
  ETHEREUM,
  status,
  wallet,
} from "@/test/trace-fixtures";
import { stepView } from "./trace-display";
import { RunTrace } from "../scheduled/run-trace";

const text = (icon: string, label: string): DisplayChip => ({
  kind: "text",
  icon,
  label,
});

/** A row as the host's display makes it. */
const view = (patch: Partial<StepView> = {}): StepView => ({
  icon: "glyph:tool",
  title: "Checked USDC balance",
  chips: [],
  quiet: false,
  done: true,
  outcome: "success",
  ...patch,
});

const resizeCallbacks = new Map<Element, ResizeObserverCallback>();
beforeEach(() => {
  resizeCallbacks.clear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private targets = new Set<Element>();
      constructor(private callback: ResizeObserverCallback) {}
      observe(target: Element) {
        this.targets.add(target);
        resizeCallbacks.set(target, this.callback);
      }
      disconnect() {
        for (const target of this.targets) resizeCallbacks.delete(target);
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

/** The browser reports that the step list changed size. */
function publishLayout(body: Element) {
  act(() =>
    resizeCallbacks.get(body)?.(
      [{ target: body } as ResizeObserverEntry],
      {} as ResizeObserver,
    ),
  );
}

const note = (text: string, key = "note") => ({
  kind: "note" as const,
  key,
  text,
});

const tool = (
  id: string,
  toolName: string,
  result: unknown = { ok: true },
): ToolCallMessagePart => ({
  type: "tool-call",
  toolCallId: id,
  toolName,
  args: {},
  argsText: "{}",
  ...(result === undefined ? {} : { result }),
});

/** The folding body that belongs to a trace header or burst line. */
const fold = (toggle: HTMLElement) => toggle.nextElementSibling as HTMLElement;

const run = (steps: TaskRunState["steps"]): TaskRunState => ({
  agentId: "task-agent:9f2c1a2b3c4d",
  callId: "call-1",
  agent: "aomi/main",
  label: "swap-worker",
  status: "running",
  startedAt: Date.now(),
  steps,
});

describe("the mark", () => {
  const items = buildTraceItems(
    [
      {
        type: "tool-call",
        toolCallId: "a",
        toolName: "quote",
        args: {},
        argsText: "{}",
        result: { ok: true },
      } as never,
    ],
    [],
  ) as never;
  const show = (props: Partial<Parameters<typeof WorkingTrace>[0]>) => {
    const { container, unmount } = render(
      <WorkingTrace running={false} items={items} {...props} />,
    );
    const state = container.querySelector("svg[data-state]")!;
    const shown = state.getAttribute("data-state");
    unmount();
    return shown;
  };
  it("tells what the turn is doing, and keeps the end on the newest reply", () => {
    expect(show({ running: true })).toBe("work");
    expect(show({ waiting: true })).toBe("wait");
    expect(show({ waiting: true, asking: true })).toBe("ask");
    expect(show({})).toBe("done");
    expect(show({ outcome: "failed" })).toBe("fail");
    expect(show({ latest: false })).toBe("idle");
    expect(show({ outcome: "interrupted" })).toBe("idle");
  });
});

describe("WorkingTrace", () => {
  it("renders the same holdings row for chat, a clipped subagent, and instruction and script runs", () => {
    const display = step("Checked", "holdings", {
      icon: "glyph:wallet",
      chips: [count(2, "wallets"), count(3, "tokens"), count(2, "positions")],
      details: ["first", "second"].map((id) => ({
        label: "Wallet",
        chip: wallet("wallet", id, id),
      })),
    });
    const wallets = ["first", "second"].map((id) => ({
      id,
      name: id,
      brand: "MetaMask",
      addresses: [id],
    }));
    const read = {
      ...tool("read", "portfolio_read", { wallets: [] }),
      display,
    };
    const page = {
      kind: "tool_call" as const,
      toolName: "read_tool_output",
      sourceCallId: "read",
      childSeq: 2,
      resultPreview: '{"slice":"clipped…',
      args: {},
    };
    const child = (agent: string) => ({
      ...run([
        {
          kind: "tool_call",
          childSeq: 1,
          args: undefined,
          display,
          toolName: read.toolName,
          toolCallId: "read",
          ...(agent === "program"
            ? { codeStep: 0, resultPreview: "" }
            : { resultPreview: '{"wallets":[…' }),
        },
        ...(agent === "program" ? [] : [page]),
      ]),
      agent,
      agentId: agent,
      callId: agent,
      toolName: agent === "child" ? "task" : "run_workflow",
    });
    const { container } = render(
      <TraceAttributionContext.Provider value={{ wallets }}>
        <ChatViewContext.Provider
          value={{ threadId: "test", store: createChatViewStore() }}
        >
          <WorkingTrace
            running
            items={buildTraceItems(
              [read],
              ["child", "workflow", "program"].map(child),
            )}
          />
          {(["instructions", "script"] as const).map((kind) => (
            <RunTrace
              key={kind}
              live
              run={{
                kind,
                source: "manual",
                job_id: "job",
                thread_id: kind,
                inputs: {},
                name: "Holdings",
                started_at: 1,
                last_active_at: 2,
                summary: null,
                status: "processing",
                steps: [
                  {
                    tool: read.toolName,
                    tool_call_id: "read",
                    display,
                    label: "Holdings",
                    status: "ok",
                  },
                  ...(kind === "instructions"
                    ? [
                        {
                          tool: page.toolName,
                          source_call_id: "read",
                          label: "Read tool output",
                          status: "ok",
                        },
                      ]
                    : []),
                ],
              }}
            />
          ))}
        </ChatViewContext.Provider>
      </TraceAttributionContext.Provider>,
    );
    for (const toggle of container.querySelectorAll(
      ".aui-trace-burst > button, .aui-working-agent-header",
    ))
      fireEvent.click(toggle);
    const rows = [...container.querySelectorAll(".aui-working-step")];
    expect(rows).toHaveLength(6);
    expect(rows[0]).toHaveTextContent("Checked holdings");
    expect(rows[0]).toHaveTextContent("2 wallets");
    expect(rows[0]).toHaveTextContent("3 tokens");
    expect(rows[0]).toHaveTextContent("2 positions");
    expect(container).not.toHaveTextContent("Read tool output");
    const chips = rows.map(
      (row) => row.querySelector(".aui-working-step-chips")?.innerHTML,
    );
    expect(chips[0]).toBeTruthy();
    expect(rows[0]!.querySelector("[data-wallet-pile]")).toBeTruthy();
    for (const rendered of chips.slice(1)) expect(rendered).toEqual(chips[0]);
  });

  it.each([
    ["evm_commit_txs", "glyph:sign", "Asked to sign"],
    ["evm_simulate", "glyph:simulate", "Simulated"],
  ] as const)(
    "keeps both networks accessible in a single %s burst",
    (method, icon, action) => {
      const request = (id: string, network: typeof BASE) => ({
        ...tool(id, method),
        display: {
          icon,
          tier: 1,
          title: {
            source: "model",
            running: "Working",
            done: `${action} on ${network.label}`,
          },
          chips: [network, wallet("rabby", "Rabby")],
        } satisfies Display,
      });
      const items = buildTraceItems(
        [
          request("first", BASE),
          request("second", chain("eip155:42161", "Arbitrum")),
        ],
        [],
      );
      const { getByTestId, getByText } = render(
        <WorkingTrace running={false} items={items} />,
      );
      const title = getByTestId("trace-burst-title");
      expect(title.textContent).toBe(
        method === "evm_simulate"
          ? "Simulations · Base + Arbitrum"
          : "Wallet requests",
      );
      fireEvent.click(title);
      expect(getByText(`${action} on Base`)).toBeInTheDocument();
      expect(getByText(`${action} on Arbitrum`)).toBeInTheDocument();
    },
  );

  it("shows active Working time and freezes the elapsed duration on completion", () => {
    vi.useFakeTimers();
    try {
      const startedAtMs = Date.now() - 5_000;
      const items = buildTraceItems([tool("tool-0", "get_chain_context")], []);
      const view = render(
        <WorkingTrace running items={items} startedAtMs={startedAtMs} />,
      );
      expect(view.getByText("Working")).toBeInTheDocument();
      expect(view.getByLabelText("Working time")).toHaveTextContent("5s");
      // No step count while the work runs.
      expect(view.queryByText(/\d+ steps?$/)).toBeNull();
      act(() => vi.advanceTimersByTime(2_000));
      expect(view.getByLabelText("Working time")).toHaveTextContent("7s");
      view.rerender(
        <WorkingTrace
          running={false}
          items={items}
          startedAtMs={startedAtMs}
        />,
      );
      act(() => vi.advanceTimersByTime(2_000));
      expect(view.queryByLabelText("Working time")).toBeNull();
      expect(
        view.getByRole("button", { name: /Worked for 7s/ }),
      ).toBeInTheDocument();
      expect(view.getByText(/· 1 step$/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the wait when the pending row remounts with a server turn", () => {
    vi.useFakeTimers();
    try {
      const chat = { threadId: "chat", store: createChatViewStore() };
      const row = (events: Event[]) => (
        <ChatViewContext.Provider value={chat}>
          <WorkingTrace
            key={events.length}
            running
            items={[]}
            phaseEvents={events}
            phaseTurnIds={events.length ? ["turn"] : []}
          />
        </ChatViewContext.Provider>
      );
      const view = render(row([]));
      act(() => vi.advanceTimersByTime(4_000));
      expect(view.getByLabelText("Working time")).toHaveTextContent(/^4s$/);
      view.rerender(
        row([
          {
            event_id: "started",
            sequence: 1,
            type: "turn_state_changed",
            turn_id: "turn",
            state: "processing",
            occurred_at: Date.now() / 1000,
          },
        ]),
      );
      act(() => vi.advanceTimersByTime(1_000));
      expect(view.getByLabelText("Working time")).toHaveTextContent(/^5s$/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not inflate the live count when the server clock runs behind", () => {
    const now = Date.now();
    const skew = 111 * 60_000;
    // Stamped by a server clock 111 minutes behind this one.
    const processing = (atMs: number): Event => ({
      event_id: "event-1",
      sequence: 1,
      type: "turn_state_changed",
      turn_id: "turn",
      state: "processing",
      occurred_at: (atMs - skew) / 1_000,
    });
    vi.useFakeTimers();
    try {
      vi.setSystemTime(now);
      const view = render(
        <WorkingTrace
          running
          items={[]}
          phaseEvents={[]}
          phaseTurnIds={["turn"]}
        />,
      );
      view.rerender(
        <WorkingTrace
          running
          items={[]}
          phaseEvents={[processing(now)]}
          phaseTurnIds={["turn"]}
        />,
      );
      act(() => vi.advanceTimersByTime(3_000));
      expect(view.getByLabelText("Working time")).toHaveTextContent(/^3s/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reconstructs active time across reload and pauses for wallet approval", () => {
    const now = Date.now();
    const seconds = (ms: number) => ms / 1_000;
    const phase = (
      sequence: number,
      turnId: string,
      state: "processing" | "awaiting_action",
      atMs: number,
    ): Event => ({
      event_id: `event-${sequence}`,
      sequence,
      type: "turn_state_changed",
      turn_id: turnId,
      state,
      occurred_at: seconds(atMs),
    });
    const events = [
      phase(1, "turn", "processing", now - 100_000),
      phase(2, "turn", "awaiting_action", now - 95_000),
      phase(3, "callback", "processing", now - 2_000),
    ];
    expect(activeWorkDurationMs(events, ["turn", "callback"], now)).toBe(7_000);
    expect(
      activeWorkDurationMs(events.slice(0, 2), ["turn", "callback"], now),
    ).toBe(5_000);
    vi.useFakeTimers();
    try {
      vi.setSystemTime(now);
      const view = render(
        <WorkingTrace
          running
          items={[]}
          phaseEvents={events}
          phaseTurnIds={["turn", "callback"]}
        />,
      );
      expect(view.getByLabelText("Working time")).toHaveTextContent("7s");
      act(() => vi.advanceTimersByTime(2_000));
      expect(view.getByLabelText("Working time")).toHaveTextContent("9s");
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops announcing an unfinished step as running when its turn stops", () => {
    const step = view({ done: false });
    const row = render(<ToolStepRow view={step} active animate={false} />);
    expect(row.getByText("Working")).toBeInTheDocument();
    row.rerender(<ToolStepRow view={step} active={false} animate={false} />);
    expect(row.queryByText("Working")).not.toBeInTheDocument();
  });

  it("shows every chip the host sends, in its order, and a waiting marker", () => {
    const { getByText, queryByText, container } = render(
      <ToolStepRow
        view={view({
          title: "Asked you to sign 1 transaction",
          chips: [
            text("glyph:network", "Arc"),
            text("glyph:stack", "1 transaction"),
            {
              kind: "status",
              status: "awaiting_signature",
              label: "Awaiting signature",
              icon: "glyph:pending",
            },
            text("glyph:wallet", "Rabby"),
          ],
        })}
        active={false}
        animate={false}
      />,
    );
    expect(queryByText(/more/)).not.toBeInTheDocument();
    expect(getByText("Asked you to sign 1 transaction")).toBeInTheDocument();
    expect(hasIcon(container, ClockIcon)).toBe(true);
    expect(
      Array.from(
        container.querySelector(".aui-working-step-chips")!.children,
        (chip) => chip.textContent,
      ),
    ).toEqual(["Arc", "1 transaction", "To sign", "Rabby"]);
  });

  it("wraps whole pills at narrow widths; only a name may ellipsize, never a quantity", () => {
    const { container, getByText } = render(
      <ToolStepRow
        view={view({
          chips: [
            BASE,
            text("token:generic", "aBasUSDC"),
            amount(BASE, "18838608.679512", "USDC"),
            { kind: "count", n: 1, of: "transactions", label: "1 transaction" },
          ],
        })}
        active={false}
        animate={false}
      />,
    );
    expect(container.querySelector(".aui-working-step-chips")).toHaveClass(
      "flex-wrap",
    );
    expect(container.querySelector(".aui-working-step-chips")).not.toHaveClass(
      "overflow-hidden",
    );
    expect(getByText("aBasUSDC")).toHaveClass("truncate");
    for (const kind of ["amount", "count"]) {
      const chip = container.querySelector(`[data-chip="${kind}"]`)!;
      expect(chip).toHaveClass("shrink-0");
      expect(chip.querySelector(".truncate")).toBeNull();
    }
  });

  it("draws a pile of up to three token marks before the count", () => {
    const { container } = render(
      <ToolChipView
        chip={{
          kind: "count",
          n: 4,
          of: "tokens",
          label: "4 tokens",
          marks: [
            { icon: "token:usdc" },
            { icon: "token:eth" },
            { icon: "token:generic", symbol: "aBasUSDC" },
            { icon: "token:dai" },
          ],
        }}
      />,
    );
    const pile = container.querySelector("[data-token-pile]")!;
    const marks = [...pile.querySelectorAll<HTMLElement>("[data-token-mark]")];
    expect(marks.map((mark) => mark.dataset.tokenMark)).toEqual([
      "/api/tokens/usdc/icon",
      "/api/tokens/eth/icon",
      "generic",
    ]);
    expect(container.querySelector("[data-chip]")).toHaveTextContent(
      "4 tokens",
    );
  });

  it("opens a row into the host's decoded details, addresses as named chips", () => {
    const display: Display = {
      icon: "glyph:contract-read",
      title: {
        running: "Checking",
        done: "Checked Aave USDC reserve",
        source: "model",
      },
      tier: 2,
      chips: [text("chain:eip155:8453", "Base")],
      details: [
        { label: "Function", value: "getReserveTokensAddresses" },
        {
          label: "aTokenAddress",
          chip: {
            kind: "token",
            chain: "eip155:8453",
            address: "0x4e65fe4dba92790696d040ac24aa414708f5c0ab",
            name: "Aave Base USDC",
            label: "aBasUSDC",
            icon: "token:generic",
            vouched: false,
          },
        },
      ],
    };
    const { container, getByText } = render(
      <ToolStepRow
        view={stepView("evm_call", display, true)}
        argsText='{"raw":"0x"}'
        detailText="0x00"
        active={false}
        animate={false}
      />,
    );
    fireEvent.click(getByText("Checked Aave USDC reserve"));
    const details = container.querySelector('[data-testid="trace-details"]')!;
    expect(details).toHaveTextContent("FunctiongetReserveTokensAddresses");
    // A long value wraps, never cut.
    expect(
      within(details as HTMLElement).getByText("getReserveTokensAddresses"),
    ).not.toHaveClass("truncate");
    const chip = details.querySelector('[data-chip="token"]')!;
    expect(chip).toHaveTextContent("aBasUSDC");
    // Decoded fields replace the raw bytes.
    expect(container.querySelector("pre")).toBeNull();
  });

  it("keeps a short coverage warning in the header and the full result in the step", () => {
    const full = "No matches · data incomplete";
    const warning = text("glyph:warning", full);
    const { getByText, rerender } = render(
      <ToolChipView chip={warning} inControl />,
    );
    expect(getByText("Incomplete data").closest("[data-chip]")).toHaveAttribute(
      "title",
      full,
    );
    rerender(<ToolChipView chip={warning} />);
    expect(getByText(full)).toBeInTheDocument();
    rerender(
      <ToolChipView chip={text("glyph:warning", "Fee unknown")} inControl />,
    );
    expect(getByText("Fee unknown")).toBeInTheDocument();
  });

  it("shows a cut chip amount exact and grouped on tap, hover-only in a header (G9 D2-9)", () => {
    const usdc = amount(BASE, "16,857,679", "USDC", {
      whole: "16857679.464198",
    });
    const display: Display = {
      icon: "glyph:coins",
      title: { running: "Checking", done: "Checked supply", source: "host" },
      tier: 3,
      chips: [usdc],
    };
    const { container } = render(
      <ToolStepRow
        view={stepView("supply", display, true)}
        active={false}
        animate={false}
      />,
    );
    const chip = container.querySelector<HTMLElement>('[data-chip="amount"]')!;
    const exact = "16,857,679.464198 USDC";
    expect(chip.title).toBe(`${exact} · ${usdc.address}`);
    const value = within(chip).getByRole("button", { pressed: false });
    expect(value).toHaveAttribute("title", exact);
    expect(chip).toHaveTextContent("16,857,679 USDC");
    fireEvent.click(value);
    expect(chip).toHaveTextContent(exact);

    // Inside a burst header (a button) the chip keeps the hover only.
    const header = render(<ToolChipView chip={usdc} inControl />);
    expect(header.container.querySelector("button")).toBeNull();
  });

  it("animates only badges that arrive on an existing live row, and lets them finish", () => {
    const row = (chips: DisplayChip[], done = true) => (
      <ToolStepRow
        view={view({ chips, done })}
        active={!done}
        animate={false}
        animateUpdates
      />
    );
    const pending = text("glyph:pending", "Pending");
    const base = text("glyph:network", "Base");
    const success = text("glyph:success", "Success");
    const { getByText, rerender } = render(row([pending], false));
    expect(getByText("Pending").parentElement).not.toHaveClass("aui-chip-in");

    rerender(row([base, pending]));
    expect(getByText("Base").parentElement).toHaveClass("aui-chip-in");
    expect(getByText("Pending").parentElement).not.toHaveClass("aui-chip-in");

    rerender(row([base, success]));
    expect(getByText("Success").parentElement).toHaveClass("aui-chip-in");

    // A later render keeps the arrival class (the pop isn't cut short); the
    // badge the row mounted with never gets it.
    rerender(row([base, success]));
    expect(getByText("Base").parentElement).toHaveClass("aui-chip-in");
    expect(getByText("Success").parentElement).toHaveClass("aui-chip-in");
    rerender(row([pending]));
    expect(getByText("Pending").parentElement).not.toHaveClass("aui-chip-in");
  });

  it("shows Working and its timer before the first step arrives", () => {
    vi.useFakeTimers();
    try {
      const { getByRole, getByLabelText } = render(
        <WorkingTrace running items={[]} startedAtMs={Date.now() - 3_000} />,
      );
      const status = getByRole("button", { name: /Working/ });
      expect(status).toHaveTextContent(/^Working/);
      expect(getByLabelText("Working time")).toHaveTextContent("3s");
      act(() => vi.advanceTimersByTime(1_000));
      expect(getByLabelText("Working time")).toHaveTextContent("4s");
      // Nothing to fold yet, so the header is not a toggle.
      expect(status).toBeDisabled();
      expect(status).not.toHaveTextContent(/step/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows completed duration as whole seconds", () => {
    const now = Date.now();
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      const { getByRole, rerender } = render(
        <WorkingTrace running items={[]} startedAtMs={now - 6400} />,
      );

      rerender(
        <WorkingTrace running={false} items={[]} startedAtMs={now - 6400} />,
      );

      expect(getByRole("button", { name: /Worked for/ })).toHaveTextContent(
        "Worked for 6s",
      );
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("reports a delegated span when it mounts after the run finished", () => {
    // A delegating turn's `task` part lands only once its children are done, so
    // this trace never sees running -> complete. It must still report the work.
    const now = Date.now();
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      const finished: TaskRunState = {
        ...run([]),
        status: "completed",
        startedAt: now - 9000,
        durationMs: 8600,
      };
      const { getByRole } = render(
        <WorkingTrace
          running={false}
          items={buildTraceItems([], [finished])}
          startedAtMs={finished.startedAt}
        />,
      );

      expect(getByRole("button", { name: /Worked for/ })).toHaveTextContent(
        "Worked for 9s",
      );
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("renders received text immediately without synthetic typing", () => {
    const { getByTestId, rerender } = render(
      <RenderedText text="First text" />,
    );
    expect(getByTestId("rendered-text")).toHaveTextContent("First text");
    rerender(<RenderedText text="First text, now extended" />);
    expect(getByTestId("rendered-text")).toHaveTextContent(
      "First text, now extended",
    );
  });

  it("uses Working without exposing the internal execution mode", () => {
    const { container, getByText } = render(
      <WorkingTrace running items={[]} />,
    );

    expect(getByText("Working")).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/orchestrat/i);
    expect(container).not.toHaveTextContent("0 steps");
  });

  it("keeps the trace body mounted while animating it open and closed", () => {
    const { getByRole, getByText } = render(
      <WorkingTrace running items={[note("Checking the request")]} />,
    );
    const toggle = getByRole("button", { name: /Working/ });
    const body = fold(toggle);
    const text = getByText("Checking the request");

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(body).toHaveAttribute("aria-hidden", "false");
    expect(body).toHaveClass("grid-rows-[1fr]", "opacity-100");

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(body).toHaveAttribute("aria-hidden", "true");
    expect(body).toHaveClass("grid-rows-[0fr]", "opacity-0");
    expect(body).toContainElement(text);

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(body).toHaveAttribute("aria-hidden", "false");
    expect(body).toHaveClass("grid-rows-[1fr]", "opacity-100");
    expect(body).toContainElement(text);
  });

  it("freezes active work at admission and starts the quiet timer fresh on resume", () => {
    vi.useFakeTimers();
    try {
      const now = Date.now();
      const events: Event[] = [
        {
          type: "turn_state_changed",
          state: "processing",
          turn_id: "turn",
          event_id: "1",
          sequence: 1,
          occurred_at: now - 5_000,
        },
        {
          type: "commit_admitted",
          operation_id: "op",
          commit_id: "op",
          wait: "approval",
          turn_id: "turn",
          event_id: "2",
          sequence: 2,
          occurred_at: now,
        },
      ];
      const props = {
        running: true,
        items: [],
        phaseTurnIds: ["turn", "broadcast-terminal:op"],
      };
      const view = render(
        <WorkingTrace {...props} waiting phaseEvents={events} />,
      );
      act(() => vi.advanceTimersByTime(95_000));
      expect(view.getByLabelText("Working time")).toHaveTextContent("5s");
      events.push(
        {
          type: "turn_state_changed",
          state: "complete",
          turn_id: "turn",
          event_id: "3",
          sequence: 3,
          occurred_at: Date.now(),
        },
        {
          type: "turn_state_changed",
          state: "processing",
          turn_id: "broadcast-terminal:op",
          event_id: "4",
          sequence: 4,
          occurred_at: Date.now(),
        },
      );
      view.rerender(<WorkingTrace {...props} phaseEvents={events} />);
      act(() => vi.advanceTimersByTime(1_000));
      expect(view.getByLabelText("Working time")).toHaveTextContent("6s");
      expect(view.queryByText("taking a bit longer")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("stays Working-open while it waits for a signature", () => {
    const { container, queryByText, rerender } = render(
      <WorkingTrace running waiting items={[]} />,
    );
    expect(queryByText("To sign")).not.toBeNull();
    expect(queryByText(/Worked|Finished/)).toBeNull();
    expect(
      container.querySelector("[aria-label='Working time']"),
    ).not.toBeNull();
    rerender(<WorkingTrace running items={[]} />);
    expect(queryByText("To sign")).toBeNull();
    expect(queryByText("Working")).not.toBeNull();
  });

  it("stays open until final-answer playback is ready", () => {
    vi.useFakeTimers();
    try {
      const items = [note("Checking the request")];
      const { getByRole, rerender } = render(
        <WorkingTrace running items={items} collapseReady={false} />,
      );

      rerender(
        <WorkingTrace running={false} items={items} collapseReady={false} />,
      );
      act(() => vi.advanceTimersByTime(1_000));
      const header = getByRole("button", { name: /Worked/ });
      expect(header).toHaveAttribute("aria-expanded", "true");
      expect(fold(header)).toHaveAttribute("aria-hidden", "false");

      rerender(<WorkingTrace running={false} items={items} collapseReady />);
      expect(header).toHaveAttribute("aria-expanded", "false");
      expect(fold(header)).toHaveAttribute("aria-hidden", "true");
    } finally {
      vi.useRealTimers();
    }
  });

  it("folds after inspection ends and keeps later manual reopens", () => {
    const items = buildTraceItems(
      [tool("id", "evm_call"), tool("id2", "evm_call")],
      [],
    );
    const { container, rerender } = render(
      <WorkingTrace running items={items} />,
    );
    const header = container.querySelector(".aui-working-trace-header")!;
    const child = container.querySelector(".aui-trace-burst > button")!;
    fireEvent.pointerOver(child, { pointerType: "mouse" });
    fireEvent.click(child);
    rerender(<WorkingTrace running={false} items={items} />);
    expect(header).toHaveAttribute("aria-expanded", "true");
    fireEvent.pointerOut(child);
    expect(header).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(child).toHaveAttribute("aria-expanded", "true");
  });

  it("keeps a pending signature and a failed turn open", () => {
    const items = [note("Checking the request")];
    const { container, rerender } = render(
      <WorkingTrace running items={items} />,
    );
    const header = container.querySelector(".aui-working-trace-header")!;
    rerender(<WorkingTrace running={false} waiting items={items} />);
    expect(header).toHaveAttribute("aria-expanded", "true");
    rerender(<WorkingTrace running={false} outcome="failed" items={items} />);
    expect(header).toHaveAttribute("aria-expanded", "true");
  });

  it("does not read Swap innerHTML on 1s clock ticks while running", () => {
    vi.useFakeTimers();
    // jsdom has no motion, so Swap would take its reduced-motion branch that
    // never snapshots: stub a browser that animates.
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    Element.prototype.animate = vi.fn() as never;
    const descriptor = Object.getOwnPropertyDescriptor(
      Element.prototype,
      "innerHTML",
    );
    let reads = 0;
    Object.defineProperty(Element.prototype, "innerHTML", {
      configurable: true,
      get() {
        reads += 1;
        return descriptor?.get?.call(this) ?? "";
      },
      set(value: string) {
        descriptor?.set?.call(this, value);
      },
    });
    try {
      render(
        <WorkingTrace
          running
          items={buildTraceItems([tool("tool-1", "get_chain_context")], [])}
        />,
      );
      expect(reads).toBeGreaterThan(0);
      reads = 0;
      act(() => vi.advanceTimersByTime(3_000));
      expect(reads).toBe(0);
    } finally {
      if (descriptor)
        Object.defineProperty(Element.prototype, "innerHTML", descriptor);
      delete (Element.prototype as Partial<Element>).animate;
      vi.useRealTimers();
    }
  });

  it("keeps the reader's reopened completed trace expanded after a chat revisit", () => {
    vi.useFakeTimers();
    try {
      const store = createChatViewStore();
      const context = { threadId: "chat-a", store };
      const completedTrace = (
        <ChatViewContext.Provider value={context}>
          <WorkingTrace
            running={false}
            items={[note("Checked the request")]}
            collapseReady
          />
        </ChatViewContext.Provider>
      );
      const first = render(completedTrace);
      const header = first.getByRole("button", { name: /Finished/ });
      expect(header).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(header);
      expect(header).toHaveAttribute("aria-expanded", "true");
      first.unmount();
      const revisited = render(completedTrace);
      act(() => vi.advanceTimersByTime(1_000));
      const reopened = revisited.getByRole("button", { name: /Finished/ });
      expect(reopened).toHaveAttribute("aria-expanded", "true");
      expect(fold(reopened)).toHaveAttribute("aria-hidden", "false");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the subagent section open when a sibling arrives, results reorder, and a parent step follows", () => {
    const view = { threadId: "chat", store: createChatViewStore() };
    const first = {
      ...run([]),
      agentId: "a",
      callId: "batch:1",
      label: "Read price",
    };
    const second = {
      ...run([]),
      agentId: "b",
      callId: "batch:2",
      label: "Read gas",
    };
    const trace = (runs: TaskRunState[], tools: ToolCallMessagePart[] = []) => (
      <ChatViewContext.Provider value={view}>
        <WorkingTrace running items={buildTraceItems(tools, runs)} />
      </ChatViewContext.Provider>
    );
    const { container, rerender } = render(trace([second]));
    const child = (id: string) =>
      container.querySelector<HTMLElement>(
        `[data-agent-id="${id}"] .aui-working-agent-header`,
      )!;
    expect(child("b")).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(child("b"));
    rerender(trace([second, first]));
    expect(container.querySelector(".aui-trace-burst")).toBeNull();
    expect(child("a")).toHaveAttribute("aria-expanded", "false");
    expect(child("b")).toHaveAttribute("aria-expanded", "true");
    const batch = tool("batch", "task", {
      results: [{ agent_id: "a" }, { agent_id: "b" }],
    });
    const done = [first, second].map((child) => ({
      ...child,
      status: "completed" as const,
      message: "Finished",
    }));
    rerender(trace(done, [batch, tool("read", "evm_call")]));
    expect(child("b")).toHaveAttribute("aria-expanded", "true");
    expect(child("a")).toHaveAttribute("aria-expanded", "false");
    expect(container.querySelectorAll(".aui-working-agent")).toHaveLength(2);
    expect(
      container.querySelector(".aui-trace-burst > button"),
    ).toHaveTextContent("evm_call");
  });

  it("remembers the open child inside the folded final trace after a remount", () => {
    const view = { threadId: "chat", store: createChatViewStore() };
    const trace = (live: boolean) => (
      <ChatViewContext.Provider value={view}>
        <WorkingTrace
          key={String(live)}
          viewKey={live ? "temp" : "final"}
          running={live}
          items={buildTraceItems(
            [],
            [
              {
                ...run([]),
                status: live ? ("running" as const) : ("completed" as const),
                message: "Checked",
              },
            ],
          )}
        />
      </ChatViewContext.Provider>
    );
    const { container, rerender, unmount } = render(trace(true));
    fireEvent.click(container.querySelector(".aui-working-agent-header")!);
    rerender(trace(false));
    const parent = container.querySelector(".aui-working-trace-header")!;
    expect(parent).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(parent);
    expect(
      container.querySelector(".aui-working-agent-header"),
    ).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(parent);
    unmount();
    expect(
      render(trace(false)).container.querySelector(".aui-working-trace-header"),
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("keeps successful wallet refreshes in details and failed parent checks visible", () => {
    const child = {
      ...run([]),
      status: "completed" as const,
      message: "Ready",
    };
    const task = tool("call-1", "task", {
      results: [{ agent_id: child.agentId }],
    });
    const renderRows = (result: unknown) => {
      const review = {
        ...tool("review", "get_user_state", result),
        display: step("Reviewed", "Base swap", {
          quiet: true,
          icon: "glyph:wallet",
        }),
      };
      return (
        <WorkingTrace
          running
          items={buildTraceItems([task, review], [child])}
        />
      );
    };
    const { container, rerender } = render(renderRows({ ok: true }));
    expect(container.querySelector(".aui-trace-burst")).toBeNull();
    const header = container.querySelector(".aui-working-agent-header")!;
    expect(header).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(header);
    expect(
      container.querySelector(".aui-working-agent-rail"),
    ).toHaveTextContent("Reviewed Base swap");
    rerender(renderRows({ error: "failed" }));
    expect(
      container.querySelector(".aui-trace-burst > button"),
    ).toHaveTextContent("Reviewed Base swap");
    expect(header).toHaveAttribute("aria-expanded", "true");
  });

  it("names each batched child from its own work order", () => {
    // History carries the mother's `{tasks: […]}` batch and the per-child
    // results, but no live sidecar. Each row still belongs to one work order,
    // so it must show that order's label instead of the bare placeholder.
    const delegatedTask = {
      type: "tool-call" as const,
      argsText: "{}",
      toolCallId: "call-batch",
      toolName: "task",
      args: {
        tasks: [
          { label: "Ethereum latest block", prompt: "one" },
          { label: "Base latest block", prompt: "two" },
        ],
      },
      result: {
        status: "completed",
        results: [
          { agent_id: "task-agent:first", status: "completed" },
          { agent_id: "task-agent:second", status: "completed" },
        ],
      },
    } satisfies ToolCallMessagePart;

    const { getByText, queryByText } = render(
      <WorkingTrace
        running={false}
        items={buildTraceItems([delegatedTask], [])}
      />,
    );

    expect(getByText("Ethereum latest block")).toBeInTheDocument();
    expect(getByText("Base latest block")).toBeInTheDocument();
    expect(queryByText("agent")).toBeNull();
  });
});

describe("step window", () => {
  // jsdom has no layout. Each row is `rowPx` tall (an agent row grows with its
  // child steps), and the window scrolls within its max-height.
  let rowPx = 28;
  let rowReads = 0;
  const tops = new WeakMap<Element, number>();
  const scrollWrites: { top: number; maxHeight: string }[] = [];
  const frameQueue = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  const saved = new Map<string, PropertyDescriptor | undefined>();

  const rowHeight = (row: Element) => {
    rowReads += 1;
    return (
      rowPx *
      (1 +
        row.querySelectorAll(".aui-working-agent-rail .aui-trace-row").length)
    );
  };
  const isWindow = (el: Element) =>
    el.classList.contains("aui-working-trace-scroll");
  const contentHeight = (el: Element) =>
    [...(el.firstElementChild?.children ?? [])].reduce(
      (sum, row) =>
        sum +
        rowPx *
          (1 +
            row.querySelectorAll(".aui-working-agent-rail .aui-trace-row")
              .length),
      8,
    );

  beforeEach(() => {
    rowPx = 28;
    rowReads = 0;
    scrollWrites.length = 0;
    frameQueue.clear();
    for (const property of ["scrollHeight", "clientHeight", "scrollTop"])
      saved.set(
        property,
        Object.getOwnPropertyDescriptor(HTMLElement.prototype, property),
      );
    Object.defineProperties(HTMLElement.prototype, {
      scrollHeight: {
        configurable: true,
        get(this: HTMLElement) {
          if (this.classList.contains("aui-trace-row")) return rowHeight(this);
          return isWindow(this) ? contentHeight(this) : 0;
        },
      },
      clientHeight: {
        configurable: true,
        get(this: HTMLElement) {
          if (!isWindow(this)) return 0;
          const cap = Number.parseFloat(this.style.maxHeight);
          const content = contentHeight(this);
          return Number.isNaN(cap) ? content : Math.min(cap, content);
        },
      },
      scrollTop: {
        configurable: true,
        get(this: HTMLElement) {
          return tops.get(this) ?? 0;
        },
        set(this: HTMLElement, value: number) {
          if (!isWindow(this)) return;
          const top = Math.max(
            0,
            Math.min(value, contentHeight(this) - this.clientHeight),
          );
          tops.set(this, top);
          scrollWrites.push({ top, maxHeight: this.style.maxHeight });
        },
      },
    });
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frameQueue.set(++nextFrame, callback);
      return nextFrame;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      frameQueue.delete(id);
    });
  });
  afterEach(() => {
    for (const [property, descriptor] of saved) {
      if (descriptor)
        Object.defineProperty(HTMLElement.prototype, property, descriptor);
      else Reflect.deleteProperty(HTMLElement.prototype, property);
    }
  });

  /** Run animation frames until the window settles. */
  const frames = () =>
    act(() => {
      for (let round = 0; round < 50 && frameQueue.size > 0; round++) {
        const due = [...frameQueue.values()];
        frameQueue.clear();
        for (const callback of due) callback(performance.now());
      }
    });

  const tools = (count: number, { pendingLast = false } = {}) =>
    Array.from({ length: count }, (_, index) =>
      tool(
        `tool-${index}`,
        "get_chain_context",
        pendingLast && index === count - 1 ? undefined : { ok: true },
      ),
    );

  /** Render a trace with one burst and open that burst's line. */
  const openBurst = (trace: React.ReactElement) => {
    const view = render(trace);
    const line = view.container.querySelector<HTMLButtonElement>(
      ".aui-trace-burst > button",
    )!;
    fireEvent.click(line);
    expect(line).toHaveAttribute("aria-expanded", "true");
    const viewport = view.container.querySelector<HTMLElement>(
      ".aui-working-trace-scroll",
    )!;
    return { ...view, line, viewport, body: viewport.firstElementChild! };
  };
  const bottom = (viewport: HTMLElement) =>
    viewport.scrollHeight - viewport.clientHeight;

  it("keeps a package activation in one 12-step burst between notes, live and on replay", () => {
    const display: Display = {
      icon: "glyph:package",
      tier: 1,
      title: { running: "Activating", done: "Activated", source: "host" },
      chips: [text("package:aomi/aave", "Aave")],
    };
    const activation = { ...tool("activate", "activate_package"), display };
    const reads = tools(11);
    const trace = (running: boolean) => {
      const items = buildTraceItems(
        [
          { type: "text" as const, text: "Checking your position." },
          ...reads.slice(0, 2),
          activation,
          ...reads.slice(2),
          { type: "text" as const, text: "Here is what I found." },
        ],
        [],
      );
      return <WorkingTrace running={running} items={items} />;
    };
    const view = openBurst(trace(true));
    expect(view.container.querySelectorAll(".aui-trace-burst")).toHaveLength(1);
    expect(view.line).toHaveTextContent("12 steps");
    expect(view.body.children).toHaveLength(12);
    expect(view.body.children[2]).toHaveTextContent("ActivatedDoneAave");
    fireEvent.click(view.getByText("Show all 12 steps"));
    expect(view.viewport.style.maxHeight).toBe("");
    expect(view.body.children[2]).toHaveTextContent("Aave");
    view.unmount();

    const replay = openBurst(trace(false));
    expect(replay.container.querySelectorAll(".aui-trace-burst")).toHaveLength(
      1,
    );
    expect(replay.line).toHaveTextContent("12 steps");
    expect(replay.viewport.scrollTop).toBe(0);
    expect(replay.body.children[2]).toHaveTextContent("ActivatedDoneAave");
  });

  it("keeps subagent activity outside the parent step window", () => {
    rowPx = 60;
    const delegated = (steps: TaskRunState["steps"]) =>
      buildTraceItems(tools(6), [run(steps)]);
    const { viewport, body, container, rerender } = openBurst(
      <WorkingTrace running items={delegated([])} />,
    );
    frames();
    const before = viewport.scrollTop;
    expect(before).toBe(0);

    rerender(
      <WorkingTrace
        running
        items={delegated([
          {
            kind: "tool_call",
            toolName: "get_chain_context",
            args: null,
            resultPreview: "",
            childSeq: 1,
          },
        ])}
      />,
    );
    publishLayout(body);
    frames();

    expect(viewport.scrollTop).toBe(before);
    expect(viewport.querySelector(".aui-working-agent")).toBeNull();
    expect(
      container.querySelector(".aui-working-agent-header"),
    ).toHaveAttribute("aria-expanded", "false");
    expect(viewport).toHaveAttribute("tabindex", "0");
    expect(container).toHaveTextContent("Show all 6 steps");
  });

  it("keeps the live inner window at the latest child step", () => {
    const { viewport, body, container, rerender } = openBurst(
      <WorkingTrace running items={buildTraceItems(tools(6), [])} />,
    );
    frames();
    expect(viewport.scrollTop).toBe(bottom(viewport));
    // Our own scrolling is not the reader taking over.
    fireEvent.scroll(viewport);

    const newest = (result?: unknown) =>
      buildTraceItems(
        [...tools(6), tool("tool-6", "get_block_number", result)],
        [],
      );
    rerender(<WorkingTrace running items={newest()} />);
    frames();
    expect(viewport.scrollTop).toBe(bottom(viewport));
    expect(viewport.lastElementChild?.lastElementChild).toHaveTextContent(
      "get_block_number",
    );

    rerender(<WorkingTrace running items={newest({ block: 1 })} />);
    rowPx = 32;
    publishLayout(body);
    frames();
    expect(viewport.scrollTop).toBe(bottom(viewport));
    expect(container).toHaveTextContent("Show all 7 steps");
  });

  it("uses natural observed layout for overflow and following without forcing a height read on each update", () => {
    const live = (count: number, pendingLast: boolean) =>
      buildTraceItems(tools(count, { pendingLast }), []);
    const { viewport, body, container, line, rerender } = openBurst(
      <WorkingTrace running items={live(6, true)} />,
    );
    frames();
    expect(viewport.scrollTop).toBe(bottom(viewport));

    // A result landing re-renders the row; heights wait for the observer.
    rowReads = 0;
    rerender(<WorkingTrace running items={live(6, false)} />);
    expect(rowReads).toBe(0);
    rowPx = 36;
    publishLayout(body);
    expect(rowReads).toBeGreaterThan(0);
    frames();
    expect(viewport.scrollTop).toBe(bottom(viewport));

    // The reader scrolls up: new steps no longer move the window.
    viewport.scrollTop = 0;
    fireEvent.wheel(viewport);
    frames();
    rerender(<WorkingTrace running items={live(7, true)} />);
    publishLayout(body);
    frames();
    expect(viewport.scrollTop).toBe(0);

    // A finished list stays where the reader left it, and reopens at its first step.
    rerender(<WorkingTrace running={false} items={live(7, false)} />);
    viewport.scrollTop = 40;
    publishLayout(body);
    frames();
    expect(viewport.scrollTop).toBe(40);
    fireEvent.click(line);
    fireEvent.click(line);
    expect(viewport.scrollTop).toBe(0);

    const cap = viewport.style.maxHeight;
    expect(cap).toMatch(/px$/);
    fireEvent.click(
      container.querySelector<HTMLButtonElement>(".aui-working-trace-more")!,
    );
    expect(container).toHaveTextContent("Show fewer");
    expect(viewport.style.maxHeight).toBe("");
    fireEvent.click(
      container.querySelector<HTMLButtonElement>(".aui-working-trace-more")!,
    );
    expect(container).toHaveTextContent("Show all 7 steps");
    expect(viewport.style.maxHeight).toBe(cap);
  });

  it("leaves a trace within the overflow tolerance uncapped", () => {
    // Five rows that are only slightly taller than four rows' window: a cap
    // there would show a Show all and fades for a few pixels of scrolling.
    rowPx = 20;
    const { viewport, body, container } = openBurst(
      <WorkingTrace running={false} items={buildTraceItems(tools(5), [])} />,
    );
    publishLayout(body);
    expect(viewport.style.maxHeight).toBe("");
    expect(viewport).not.toHaveAttribute("tabindex");
    expect(container).not.toHaveTextContent("Show all");

    rowPx = 28;
    publishLayout(body);
    expect(viewport.style.maxHeight).toBe(`${4 * 28 + 14}px`);
    expect(container).toHaveTextContent("Show all 5 steps");
  });

  it("pins the window to its newest step once the cap lands", () => {
    // The cap can arrive after the rows: the follow must scroll the capped
    // window, not the uncapped one before it.
    rowPx = 20;
    const { viewport, body } = openBurst(
      <WorkingTrace running items={buildTraceItems(tools(5), [])} />,
    );
    frames();
    expect(viewport.style.maxHeight).toBe("");
    scrollWrites.length = 0;

    rowPx = 28;
    publishLayout(body);
    frames();

    const cap = `${4 * 28 + 14}px`;
    expect(viewport.style.maxHeight).toBe(cap);
    expect(scrollWrites).toContainEqual({
      top: bottom(viewport),
      maxHeight: cap,
    });
    expect(viewport.scrollTop).toBe(bottom(viewport));
    expect(viewport.scrollTop).toBeGreaterThan(0);
  });
});

describe("context steps", () => {
  // The burst line repeats a single step's label; read the step row itself.
  const stepRow = (container: HTMLElement) =>
    container.querySelector<HTMLElement>(".aui-working-step")!;
  const compacted = {
    type: "tool-call" as const,
    argsText: "{}",
    toolCallId: "context:event-9",
    toolName: "aomi:context",
    args: {
      kind: "compacted",
      published: true,
      tokensBefore: 151_000,
      tokensAfter: 38_000,
      durationMs: 2_400,
    },
    result: {},
  } satisfies ToolCallMessagePart;
  const trimmed = {
    ...compacted,
    toolCallId: "context:event-8",
    args: {
      kind: "trimmed",
      tool: "evm_commit_txs",
      id: "t_cc98",
      bytes: 70_551,
      tokens: 47,
    },
  } satisfies ToolCallMessagePart;

  it("show a summary in progress, then its result in the same row", () => {
    const compacting = {
      ...compacted,
      args: { kind: "compacting", tokensBefore: 151_000 },
    } satisfies ToolCallMessagePart;
    const view = render(
      <WorkingTrace running items={buildTraceItems([compacting], [])} />,
    );
    const row = within(stepRow(view.container));
    expect(row.getByText("Summarizing earlier conversation")).toBeTruthy();
    expect(row.getByText("151k tokens")).toBeTruthy();
    view.rerender(
      <WorkingTrace running items={buildTraceItems([compacted], [])} />,
    );
    const settled = within(stepRow(view.container));
    expect(settled.getByText("Summarized earlier conversation")).toBeTruthy();
    expect(settled.getByText("151k to 38k tokens")).toBeTruthy();
    expect(view.container.querySelectorAll(".aui-working-step")).toHaveLength(
      1,
    );
  });

  it("read as plain steps with their sizes", () => {
    const { container, getByText, queryByText } = render(
      <WorkingTrace
        running={false}
        outcome="complete"
        items={buildTraceItems([trimmed, compacted], [])}
      />,
    );
    expect(queryByText("Trimmed evm_commit_txs output")).toBeNull();
    expect(getByText("Summarized earlier conversation")).toBeTruthy();
    const row = within(stepRow(container));
    expect(row.getByText("151k to 38k tokens")).toBeTruthy();
  });
});

describe("reading a shortened output", () => {
  const trimmed = {
    type: "tool-call" as const,
    argsText: "{}",
    toolCallId: "context:event-8",
    toolName: "aomi:context",
    args: {
      kind: "trimmed",
      tool: "evm_commit_txs",
      id: "t_cc98",
      bytes: 70,
      tokens: 4,
    },
    result: {},
  } satisfies ToolCallMessagePart;
  const output = JSON.stringify({ commits: [{ id: "c1" }], ok: true });
  const read = (n: number, offset: number, limit: number) => {
    const slice = output.slice(offset, offset + limit);
    const next = offset + slice.length;
    return {
      type: "tool-call" as const,
      toolCallId: `read-${n}`,
      toolName: "read_tool_output",
      args: { id: "t_cc98", offset, limit },
      argsText: JSON.stringify({ id: "t_cc98", offset, limit }),
      result: {
        id: "t_cc98",
        total_chars: output.length,
        offset,
        slice,
        next_offset: next < output.length ? next : null,
        eof: next >= output.length,
      },
    } satisfies ToolCallMessagePart;
  };
  const reads = [read(1, 0, 15), read(2, 15, 15), read(3, 30, 15)];

  it("fold consecutive pages into one row with the host's title and the text read", () => {
    const shown = (part: ReturnType<typeof read>) => ({
      ...part,
      display: {
        icon: "glyph:search" as const,
        title: {
          running: "Reading saved result",
          done: "Read saved result",
          source: "host" as const,
        },
        tier: 4,
        quiet: true,
        chips: [text("glyph:receipt", "earlier step")],
      },
    });
    const items = buildTraceItems([trimmed, ...reads.map(shown)], []);
    expect(items.map((item) => item.kind)).toEqual(["read"]);
    const { container, getByText } = render(
      <WorkingTrace running={false} outcome="complete" items={items} />,
    );
    const row = within(
      container.querySelector<HTMLElement>(".aui-working-step")!,
    );
    expect(getByText("Read saved result")).toBeTruthy();
    expect(row.getByText("earlier step")).toBeTruthy();
    expect(container.querySelector("pre")?.textContent).toBe(
      JSON.stringify(JSON.parse(output), null, 2),
    );
  });

  it("show a page the host sent no display for as its tool name", () => {
    const { container } = render(
      <WorkingTrace
        running={false}
        outcome="complete"
        items={buildTraceItems([trimmed, reads[0]], [])}
      />,
    );
    expect(container.querySelector(".aui-trace-burst")).toHaveTextContent(
      "read_tool_output",
    );
  });
});

it("retires the cursor during a gap in live narration and restores it on new text", () => {
  vi.useFakeTimers();
  try {
    const view = render(<RenderedText text="Checking." streaming />);
    const status = () => view.getByTestId("rendered-text").dataset.status;
    expect(status()).toBe("running");
    act(() => vi.advanceTimersByTime(700));
    expect(status()).toBe("complete");
    view.rerender(<RenderedText text="Checking. More." streaming />);
    act(() => vi.advanceTimersByTime(200));
    expect(status()).toBe("running");
    // What is left when it ends is there within a moment.
    view.rerender(<RenderedText text="Checking. More." />);
    expect(status()).toBe("complete");
    act(() => vi.advanceTimersByTime(400));
    expect(view.getByTestId("rendered-text")).toHaveTextContent(
      "Checking. More.",
    );
  } finally {
    vi.useRealTimers();
  }
});

describe("a step that had Aomi sign", () => {
  const show = (commit: Partial<CommitView>, chip: DisplayChip) =>
    render(
      <TraceAttributionContext.Provider
        value={{
          commits: [
            { commit_id: "c1", signing_mode: "auto", ...commit },
          ] as never,
        }}
      >
        <WorkingTrace
          running={false}
          outcome="complete"
          items={buildTraceItems(
            [
              {
                type: "tool-call",
                toolName: "evm_commit",
                toolCallId: "sign",
                args: {},
                argsText: "{}",
                result: { commits: [{ commit_id: "c1" }] },
                display: {
                  title: { running: "Supply", done: "Supply", source: "host" },
                  icon: "glyph:sign",
                  chips: [chip],
                  details: [],
                  refs: [],
                },
              } as never,
            ],
            [],
          )}
        />
      </TraceAttributionContext.Provider>,
    );
  const failure_code = "commit_send_insufficient_funds";

  it("says Trying again, never To sign, while it waits to be sent", () => {
    const { container } = show(
      { state: "awaiting_broadcast", failure_code },
      status("awaiting_signature", "Awaiting signature"),
    );
    expect(container).toHaveTextContent("Trying again");
    expect(container).not.toHaveTextContent(/To sign|Awaiting/);
  });

  it("says Not sent, never Reverted, when it never went out", () => {
    const { container } = show(
      { state: "failed", failure_code, transaction_id: "0xmade" },
      status("failed", "Reverted"),
    );
    expect(container).toHaveTextContent("Not sent");
    expect(container).not.toHaveTextContent("Reverted");
  });
});
