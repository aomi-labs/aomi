import { act, fireEvent, render, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolCallMessagePart } from "@assistant-ui/react";

import type { Event } from "@aomi-labs/client";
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
      return <span data-testid="rendered-text">{part.text}</span>;
    },
  };
});

import {
  activeWorkDurationMs,
  MinimalWorkingTrace,
  RenderedText,
  WorkingTrace,
} from "./working-trace";
import { buildTraceItems } from "@aomi-labs/client/trace";
import { TraceAttributionContext } from "./trace-attribution";
import { ToolStepRow } from "./working-trace-rows";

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

describe("WorkingTrace", () => {
  it("shows active Working time and freezes the elapsed duration on completion", () => {
    vi.useFakeTimers();
    try {
      const startedAtMs = Date.now() - 5_000;
      const items = buildTraceItems([tool("tool-0", "get_chain_context")], []);
      const view = render(
        <WorkingTrace
          running
          items={items}
          revealed={1}
          startedAtMs={startedAtMs}
        />,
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
          revealed={1}
          startedAtMs={startedAtMs}
        />,
      );
      act(() => vi.advanceTimersByTime(2_000));
      expect(view.queryByLabelText("Working time")).toBeNull();
      expect(
        view.getByRole("button", { name: /Worked for 7s/ }),
      ).toBeInTheDocument();
      expect(view.getByText("1 step")).toBeInTheDocument();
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
          revealed={0}
          phaseEvents={[]}
          phaseTurnIds={["turn"]}
        />,
      );
      view.rerender(
        <WorkingTrace
          running
          items={[]}
          revealed={0}
          phaseEvents={[processing(now)]}
          phaseTurnIds={["turn"]}
        />,
      );
      act(() => vi.advanceTimersByTime(3_000));
      expect(view.getByLabelText("Working time")).toHaveTextContent(/^3s$/);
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
          revealed={0}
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

  it("keeps ownership and transaction facts without an overflow bubble", () => {
    const { getByText, queryByText, container } = render(
      <ToolStepRow
        interpretation={{
          icon: "tool",
          title: "Commit transactions",
          confidence: "high",
          rawLabel: "evm_commit_txs",
          failed: false,
          outcome: "waiting",
          chips: [
            {
              id: "agent:hoodit",
              attribution: "agent",
              label: "Hoodit",
              icon: "agent",
            },
            {
              id: "skill:portfolio",
              attribution: "agent",
              label: "Portfolio",
              icon: "skill:portfolio",
            },
            { label: "Arc", icon: "block", essential: true },
            { label: "1 tx", icon: "receipt", essential: true },
            { label: "Pending confirmation", icon: "pending", essential: true },
            { label: "extra", icon: "gas" },
            { label: "hidden", icon: "gas" },
            { label: "iconless" },
          ],
        }}
        done
        active={false}
        animate={false}
      />,
    );
    for (const label of [
      "Hoodit",
      "Portfolio",
      "Arc",
      "1 tx",
      "Pending confirmation",
      "extra",
    ]) {
      expect(getByText(label)).toBeInTheDocument();
    }
    expect(queryByText("hidden")).not.toBeInTheDocument();
    expect(queryByText("iconless")).not.toBeInTheDocument();
    expect(queryByText(/more/)).not.toBeInTheDocument();
    expect(hasIcon(container, ClockIcon)).toBe(true);
    expect(
      Array.from(
        container.querySelector(".aui-working-step-chips")!.children,
        (chip) => chip.textContent,
      ),
    ).toEqual([
      "Arc",
      "1 tx",
      "Pending confirmation",
      "extra",
      "Hoodit",
      "Portfolio",
    ]);
  });

  it("animates only badges that arrive on an existing live row", () => {
    const base = {
      icon: "tool" as const,
      title: "Commit transactions",
      confidence: "high" as const,
      rawLabel: "evm_commit_txs",
      failed: false,
    };
    const { getByText, rerender } = render(
      <ToolStepRow
        interpretation={{
          ...base,
          chips: [{ label: "Pending", icon: "pending" }],
        }}
        done={false}
        active
        animate={false}
        animateUpdates
      />,
    );

    expect(getByText("Pending").parentElement).not.toHaveClass("animate-in");

    rerender(
      <ToolStepRow
        interpretation={{
          ...base,
          chips: [
            { label: "Base", icon: "block" },
            { label: "Pending", icon: "pending" },
          ],
        }}
        done
        active={false}
        animate={false}
        animateUpdates
      />,
    );

    expect(getByText("Base").parentElement).toHaveClass("animate-in");
    expect(getByText("Pending").parentElement).not.toHaveClass("animate-in");

    rerender(
      <ToolStepRow
        interpretation={{
          ...base,
          chips: [
            { label: "Base", icon: "block" },
            { label: "Success", icon: "success" },
          ],
        }}
        done
        active={false}
        animate={false}
        animateUpdates
      />,
    );

    expect(getByText("Base").parentElement).not.toHaveClass("animate-in");
    expect(getByText("Success").parentElement).toHaveClass("animate-in");

    rerender(
      <ToolStepRow
        interpretation={{
          ...base,
          chips: [
            { label: "Base", icon: "block" },
            { label: "Success", icon: "success" },
          ],
        }}
        done
        active={false}
        animate={false}
        animateUpdates
      />,
    );

    expect(getByText("Base").parentElement).not.toHaveClass("animate-in");
    expect(getByText("Success").parentElement).not.toHaveClass("animate-in");

    rerender(
      <ToolStepRow
        interpretation={{
          ...base,
          chips: [
            { label: "Base", icon: "block" },
            { label: "21,000 gas", icon: "gas" },
            { label: "Success", icon: "success" },
          ],
        }}
        done
        active={false}
        animate={false}
      />,
    );

    expect(getByText("21,000 gas").parentElement).not.toHaveClass("animate-in");
  });

  it("shows Working and its timer before the first step arrives", () => {
    vi.useFakeTimers();
    try {
      const { getByRole, getByLabelText, queryByRole } = render(
        <MinimalWorkingTrace startedAtMs={Date.now() - 3_000} />,
      );
      const status = getByRole("status", { name: "Aomi is working" });
      expect(status).toHaveTextContent(/^Working/);
      expect(getByLabelText("Working time")).toHaveTextContent("3s");
      act(() => vi.advanceTimersByTime(1_000));
      expect(getByLabelText("Working time")).toHaveTextContent("4s");
      // Nothing to fold yet, so the header is not a toggle.
      expect(queryByRole("button", { name: /Working/ })).toBeDisabled();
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
        <WorkingTrace
          running
          items={[]}
          revealed={0}
          startedAtMs={now - 6400}
        />,
      );

      rerender(
        <WorkingTrace
          running={false}
          items={[]}
          revealed={0}
          startedAtMs={now - 6400}
        />,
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
          revealed={1}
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
      <WorkingTrace running items={[]} revealed={0} />,
    );

    expect(getByText("Working")).toBeInTheDocument();
    expect(container).not.toHaveTextContent(/orchestrat/i);
    expect(container).not.toHaveTextContent("0 steps");
  });

  it("keeps the trace body mounted while animating it open and closed", () => {
    const { getByRole, getByText } = render(
      <WorkingTrace
        running
        items={[note("Checking the request")]}
        revealed={1}
      />,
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

  it("stays Working-open while it waits for a signature", () => {
    const { container, queryByText, rerender } = render(
      <WorkingTrace running waiting items={[]} revealed={0} />,
    );
    expect(queryByText("Waiting for your signature")).not.toBeNull();
    expect(queryByText(/Worked/)).toBeNull();
    expect(
      container.querySelector("[aria-label='Working time']"),
    ).not.toBeNull();
    rerender(<WorkingTrace running items={[]} revealed={0} />);
    expect(queryByText("Waiting for your signature")).toBeNull();
    expect(queryByText("Working")).not.toBeNull();
  });

  it("stays open until final-answer playback is ready", () => {
    vi.useFakeTimers();
    try {
      const items = [note("Checking the request")];
      const { getByRole, rerender } = render(
        <WorkingTrace
          running
          items={items}
          revealed={1}
          collapseReady={false}
        />,
      );

      rerender(
        <WorkingTrace
          running={false}
          items={items}
          revealed={1}
          collapseReady={false}
        />,
      );
      act(() => vi.advanceTimersByTime(1_000));
      const header = getByRole("button", { name: /Worked/ });
      expect(header).toHaveAttribute("aria-expanded", "true");
      expect(fold(header)).toHaveAttribute("aria-hidden", "false");

      rerender(
        <WorkingTrace
          running={false}
          items={items}
          revealed={1}
          collapseReady
        />,
      );
      expect(header).toHaveAttribute("aria-expanded", "false");
      expect(fold(header)).toHaveAttribute("aria-hidden", "true");
    } finally {
      vi.useRealTimers();
    }
  });

  it("reflects new live burst steps immediately without artificial dwell", () => {
    const first = buildTraceItems([tool("tool-1", "get_chain_context")], []);
    const second = buildTraceItems(
      [
        tool("tool-1", "get_chain_context"),
        tool("tool-2", "get_block_number", undefined),
      ],
      [],
    );
    const { container, rerender } = render(
      <WorkingTrace running items={first} revealed={1} />,
    );
    const line = container.querySelector<HTMLButtonElement>(
      ".aui-trace-burst > button",
    )!;
    expect(line).not.toHaveTextContent("2 steps");

    rerender(<WorkingTrace running items={second} revealed={2} />);
    expect(line).toHaveTextContent(/block number/i);
    expect(line).toHaveTextContent("2 steps");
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
          revealed={1}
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
            revealed={1}
            collapseReady
          />
        </ChatViewContext.Provider>
      );
      const first = render(completedTrace);
      const header = first.getByRole("button", { name: /Worked/ });
      expect(header).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(header);
      expect(header).toHaveAttribute("aria-expanded", "true");
      first.unmount();
      const revisited = render(completedTrace);
      act(() => vi.advanceTimersByTime(1_000));
      const reopened = revisited.getByRole("button", { name: /Worked/ });
      expect(reopened).toHaveAttribute("aria-expanded", "true");
      expect(fold(reopened)).toHaveAttribute("aria-hidden", "false");
    } finally {
      vi.useRealTimers();
    }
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
        revealed={2}
      />,
    );

    expect(getByText("Ethereum latest block")).toBeInTheDocument();
    expect(getByText("Base latest block")).toBeInTheDocument();
    expect(queryByText("agent")).toBeNull();
  });
});

it("keeps ownership badges visible in the mother and delegated trace", () => {
  // A row hides a badge its own label already names, so the tool's title must
  // not mention its owner.
  const attribution = {
    agents: [
      {
        agent_id: 7,
        agent: "acme/lifi",
        display_name: "LI.FI",
        metadata: { tool_names: ["get_route"] },
      },
    ],
  };
  const child = run([
    {
      kind: "tool_call",
      toolName: "get_route",
      args: {},
      resultPreview: JSON.stringify({ error: "Unavailable" }),
      childSeq: 1,
    },
  ]);
  const { container, getAllByText } = render(
    <TraceAttributionContext.Provider value={attribution}>
      <WorkingTrace
        running
        items={buildTraceItems(
          [tool("route", "get_route", { error: "Unavailable" })],
          [child],
        )}
        revealed={2}
      />
    </TraceAttributionContext.Provider>,
  );
  fireEvent.click(
    container.querySelector<HTMLButtonElement>(".aui-trace-burst > button")!,
  );
  const badges = getAllByText("LI.FI");
  expect(badges).toHaveLength(2);
  for (const badge of badges)
    expect(badge.closest("[aria-hidden='true']")).toBeNull();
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
      rowPx * (1 + row.querySelectorAll(".aui-working-agent-rail > *").length)
    );
  };
  const isWindow = (el: Element) =>
    el.classList.contains("aui-working-trace-scroll");
  const contentHeight = (el: Element) =>
    [...(el.firstElementChild?.children ?? [])].reduce(
      (sum, row) =>
        sum +
        rowPx *
          (1 + row.querySelectorAll(".aui-working-agent-rail > *").length),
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

  it("follows nested subagent steps while the trace is pinned to latest", () => {
    // Tall rows, so the window reaches its 320 px cap and a growing agent row
    // scrolls the window instead of widening it.
    rowPx = 60;
    const delegated = (steps: TaskRunState["steps"]) =>
      buildTraceItems(tools(5), [run(steps)]);
    const { viewport, body, container, rerender } = openBurst(
      <WorkingTrace running items={delegated([])} revealed={6} />,
    );
    frames();
    const before = viewport.scrollTop;
    expect(before).toBe(bottom(viewport));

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
        revealed={6}
      />,
    );
    publishLayout(body);
    frames();

    expect(viewport.scrollTop).toBeGreaterThan(before);
    expect(viewport.scrollTop).toBe(bottom(viewport));
    expect(viewport).toHaveAttribute("tabindex", "0");
    expect(container).toHaveTextContent("Show all 6 steps");
  });

  it("keeps the live inner window at the latest child step", () => {
    const { viewport, body, container, rerender } = openBurst(
      <WorkingTrace
        running
        items={buildTraceItems(tools(6), [])}
        revealed={6}
      />,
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
    rerender(<WorkingTrace running items={newest()} revealed={7} />);
    frames();
    expect(viewport.scrollTop).toBe(bottom(viewport));
    expect(viewport.lastElementChild?.lastElementChild).toHaveTextContent(
      /block number/i,
    );

    rerender(
      <WorkingTrace running items={newest({ block: 1 })} revealed={7} />,
    );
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
      <WorkingTrace running items={live(6, true)} revealed={6} />,
    );
    frames();
    expect(viewport.scrollTop).toBe(bottom(viewport));

    // A result landing re-renders the row; heights wait for the observer.
    rowReads = 0;
    rerender(<WorkingTrace running items={live(6, false)} revealed={6} />);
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
    rerender(<WorkingTrace running items={live(7, true)} revealed={7} />);
    publishLayout(body);
    frames();
    expect(viewport.scrollTop).toBe(0);

    // A finished list stays where the reader left it, and reopens at its first step.
    rerender(
      <WorkingTrace running={false} items={live(7, false)} revealed={7} />,
    );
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
    // Six rows that are only slightly taller than five rows' window: a cap
    // there would show a Show all and fades for a few pixels of scrolling.
    rowPx = 20;
    const { viewport, body, container } = openBurst(
      <WorkingTrace
        running={false}
        items={buildTraceItems(tools(6), [])}
        revealed={6}
      />,
    );
    publishLayout(body);
    expect(viewport.style.maxHeight).toBe("");
    expect(viewport).not.toHaveAttribute("tabindex");
    expect(container).not.toHaveTextContent("Show all");

    rowPx = 28;
    publishLayout(body);
    expect(viewport.style.maxHeight).toBe(`${5 * 28 + 14}px`);
    expect(container).toHaveTextContent("Show all 6 steps");
  });

  it("pins the window to its newest step once the cap lands", () => {
    // The cap can arrive after the rows: the follow must scroll the capped
    // window, not the uncapped one before it.
    rowPx = 20;
    const { viewport, body } = openBurst(
      <WorkingTrace
        running
        items={buildTraceItems(tools(6), [])}
        revealed={6}
      />,
    );
    frames();
    expect(viewport.style.maxHeight).toBe("");
    scrollWrites.length = 0;

    rowPx = 28;
    publishLayout(body);
    frames();

    const cap = `${5 * 28 + 14}px`;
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
      <WorkingTrace
        running
        items={buildTraceItems([compacting], [])}
        revealed={1}
      />,
    );
    const row = within(stepRow(view.container));
    expect(row.getByText("Summarizing earlier conversation")).toBeTruthy();
    expect(row.getByText("151k tokens")).toBeTruthy();
    view.rerender(
      <WorkingTrace
        running
        items={buildTraceItems([compacted], [])}
        revealed={1}
      />,
    );
    const settled = within(stepRow(view.container));
    expect(settled.getByText("Summarized earlier conversation")).toBeTruthy();
    expect(settled.getByText("151k to 38k tokens")).toBeTruthy();
    expect(view.container.querySelectorAll(".aui-working-step")).toHaveLength(
      1,
    );
  });

  it("read as plain steps with their sizes", () => {
    const { container, queryByText } = render(
      <WorkingTrace
        running={false}
        outcome="complete"
        items={buildTraceItems([trimmed, compacted], [])}
        revealed={1}
      />,
    );
    expect(queryByText("Trimmed evm_commit_txs output")).toBeNull();
    const row = within(stepRow(container));
    expect(row.getByText("Summarized earlier conversation")).toBeTruthy();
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

  it("fold consecutive pages into one row named after the source tool", () => {
    const items = buildTraceItems([trimmed, ...reads], []);
    expect(items.map((item) => item.kind)).toEqual(["read"]);
    const { getByText } = render(
      <WorkingTrace
        running={false}
        outcome="complete"
        items={items}
        revealed={1}
      />,
    );
    expect(getByText("Read commit transactions output")).toBeTruthy();
    expect(getByText(`All ${output.length} chars`)).toBeTruthy();
    expect(getByText("3 reads")).toBeTruthy();
  });

  it("report a partial read and an expired output", () => {
    const expired = {
      ...read(4, 0, 20),
      toolCallId: "read-x",
      args: { id: "t_gone" },
      argsText: '{"id":"t_gone"}',
      result: { error: "expired", id: "t_gone" },
    } satisfies ToolCallMessagePart;
    const { getByText } = render(
      <WorkingTrace
        running={false}
        outcome="complete"
        items={buildTraceItems([trimmed, reads[0], expired], [])}
        revealed={2}
      />,
    );
    expect(getByText("43% of 35 chars")).toBeTruthy();
    expect(getByText("Read saved tool output")).toBeTruthy();
    expect(getByText("Output expired")).toBeTruthy();
  });
});
