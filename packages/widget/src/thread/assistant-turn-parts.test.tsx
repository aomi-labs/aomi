import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { selectTaskRuns } from "@aomi-labs/react";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { OnboardingContext } from "@/frame/onboarding";

const state = vi.hoisted(() => ({
  reviewing: false,
  setOpen: vi.fn(),
  cancelGeneration: vi.fn(),
  working: vi.fn(),
  pendingActions: [] as unknown[],
  running: true,
  turnState: "processing",
  includeTool: true,
  answerText: "",
  prefixText: "",
  middleText: "",
  secondTool: false,
  trailingTool: false,
  isLast: true,
  messageId: "turn:turn-1",
  turnId: undefined as string | undefined,
  events: [] as unknown[],
  finalAnswerStartIndex: undefined as number | undefined,
  continuationTurnIds: [] as string[],
}));

vi.mock("@assistant-ui/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@assistant-ui/react")>()),
  useMessage: (selector: (message: unknown) => unknown) =>
    selector({
      id: state.messageId,
      metadata: {
        custom: {
          aomiFinalAnswerStartIndex: state.finalAnswerStartIndex,
          aomiContinuationTurnIds: state.continuationTurnIds,
        },
      },
      content: [
        ...(state.prefixText
          ? [{ type: "text" as const, text: state.prefixText }]
          : []),
        ...(state.includeTool
          ? [
              {
                type: "tool-call",
                argsText: "{}",
                toolName: "commit",
                toolCallId: "call-1",
                args: {},
                result: { status: "completed" },
              } satisfies ToolCallMessagePart,
            ]
          : []),
        ...(state.middleText
          ? [{ type: "text" as const, text: state.middleText }]
          : []),
        ...(state.secondTool
          ? [
              {
                type: "tool-call",
                argsText: "{}",
                toolName: "commit",
                toolCallId: "call-2",
                args: {},
                result: { status: "completed" },
              } satisfies ToolCallMessagePart,
            ]
          : []),
        ...(state.answerText
          ? [{ type: "text" as const, text: state.answerText }]
          : []),
        ...(state.trailingTool
          ? [
              {
                type: "tool-call",
                argsText: "{}",
                toolName: "receipt",
                toolCallId: "late-receipt",
                args: {},
                result: { status: "completed" },
              } satisfies ToolCallMessagePart,
            ]
          : []),
      ],
      status: { type: state.running ? "running" : "complete" },
      isLast: state.isLast,
    }),
}));

vi.mock("@aomi-labs/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/react")>()),
  useOptionalAomiRuntime: () => ({
    turnState: state.turnState,
    turnId: state.turnId,
    events: state.events,
    pendingActions: state.pendingActions,
    cancelGeneration: state.cancelGeneration,
  }),
  useThreadTaskRuns: () => ({}),
}));

vi.mock("@/sidebar/activity/activity-panel-context", () => ({
  useActivityPanel: () => ({
    reviewing: state.reviewing,
    open: false,
    setOpen: state.setOpen,
  }),
}));

vi.mock("./markdown-text", async () => {
  const { useMessagePartText } = await vi.importActual<
    typeof import("@assistant-ui/react")
  >("@assistant-ui/react");
  return { MarkdownText: () => <span>{useMessagePartText().text}</span> };
});

vi.mock("./working-trace-rows", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./working-trace-rows")>()),
  prefersReducedMotion: () => true,
}));

vi.mock("@/frame/guided", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/frame/guided")>()),
  GuidedWorking: state.working,
}));

import { AssistantMessageRow } from "./assistant-message-row";
import { AssistantTurnParts, turnParts } from "./assistant-turn-parts";

afterEach(cleanup);
beforeEach(() => {
  state.reviewing = false;
  state.pendingActions = [];
  state.running = true;
  state.turnState = "processing";
  state.includeTool = true;
  state.answerText = "";
  state.prefixText = "";
  state.middleText = "";
  state.secondTool = false;
  state.trailingTool = false;
  state.isLast = true;
  state.messageId = "turn:turn-1";
  state.turnId = undefined;
  state.events = [];
  state.finalAnswerStartIndex = undefined;
  state.continuationTurnIds = [];
});

describe("AssistantTurnParts lifecycle", () => {
  it("uses only actual tool steps on the guided wait and stops the running turn", () => {
    const onboarding = {
      suggestions: [],
      refresh: vi.fn(),
      onAdvance: vi.fn(),
      onInvite: vi.fn(),
    };
    const page = () => (
      <OnboardingContext.Provider value={onboarding}>
        <AssistantTurnParts />
      </OnboardingContext.Provider>
    );
    state.prefixText = "Interim note";
    state.includeTool = false;
    const view = render(page());
    expect(state.working.mock.lastCall?.[0].steps).toEqual([]);
    state.includeTool = true;
    view.rerender(page());
    view.rerender(page());
    const { steps, onStop } = state.working.mock.lastCall?.[0];
    expect(steps).toEqual([{ id: "call-1", label: "commit", state: "done" }]);
    onStop();
    expect(state.cancelGeneration).toHaveBeenCalledOnce();
  });

  it("resets the reused message slot and times a rerun from its own processing event", () => {
    vi.useFakeTimers();
    try {
      state.includeTool = false;
      const view = render(<AssistantTurnParts />);
      vi.setSystemTime(Date.now() + 133000);
      state.messageId = "placeholder";
      view.rerender(<AssistantTurnParts />);
      act(() => vi.advanceTimersByTime(2000));
      const time = view.getByLabelText("Working time");
      expect(time).toHaveTextContent(/^2s/);
      state.turnId = "rerun";
      state.events = [
        {
          type: "turn_state_changed",
          turn_id: "rerun",
          state: "processing",
          occurred_at: Date.now() - 7000,
        },
      ];
      view.rerender(<AssistantTurnParts />);
      // The backend took the message: the same row goes on, it does not restart.
      expect(view.getByLabelText("Working time")).toBe(time);
      expect(time).toHaveTextContent(/^7s/);
      state.messageId = "turn:rerun";
      view.rerender(<AssistantTurnParts />);
      act(() => vi.advanceTimersByTime(1000));
      expect(view.getByLabelText("Working time")).toHaveTextContent(/^8s/);
    } finally {
      vi.useRealTimers();
    }
  });
  it("keeps the terminal status after a draft-only interruption and preserves a real answer", () => {
    const draft = {
      type: "tool-call",
      argsText: "{}",
      args: {},
      toolName: "run_code",
      toolCallId: "draft",
      result: { error: { code: "invalid_program", phase: "draft" } },
    } satisfies ToolCallMessagePart;
    const turn = {
      messageId: "turn:1",
      running: false,
      isLast: true,
      events: [],
      taskRuns: {},
      metadata: { aomiFinalAnswerStartIndex: 1 },
    };
    for (const turnState of ["interrupted", "failed"] as const) {
      expect(turnParts({ ...turn, content: [draft], turnState })).toMatchObject(
        {
          hasTrace: true,
          traceItems: [],
          live: false,
          outcome: turnState,
        },
      );
    }
    const answer = { type: "text", text: "I couldn’t set the alert." } as const;
    expect(
      turnParts({ ...turn, content: [draft, answer], turnState: "complete" }),
    ).toMatchObject({
      hasTrace: false,
      traceItems: [],
      answerParts: [answer],
    });
  });
  it("omits internal tool lookup before grouping without moving the answer or hiding a failure", () => {
    const search = {
      type: "tool-call",
      argsText: "{}",
      args: {},
      toolName: "tool_search",
      toolCallId: "lookup",
    } satisfies ToolCallMessagePart;
    const answer = { type: "text", text: "Done." } as const;
    const { traceItems, answerParts } = turnParts({
      messageId: "turn:1",
      metadata: { aomiFinalAnswerStartIndex: 4 },
      content: [
        {
          ...search,
          toolName: "activate_package",
          toolCallId: "activation",
          result: {},
        },
        { ...search, result: { tools: [] } },
        { ...search, toolName: "evm_call", toolCallId: "read", result: {} },
        { ...search, toolCallId: "failed", result: { error: "lookup failed" } },
        answer,
      ],
      running: false,
      isLast: true,
      turnState: "complete",
      events: [],
      taskRuns: {},
    });
    expect(traceItems.map((item) => item.key)).toEqual([
      "activation",
      "read",
      "failed",
    ]);
    expect(answerParts).toEqual([answer]);
  });

  it("keeps working prose in one trace and the completed answer outside it", async () => {
    state.includeTool = false;
    state.prefixText = "Your balance is 10 ETH.";
    const view = render(<AssistantTurnParts />);
    const original = view.getByText(state.prefixText);
    expect(original).toBeVisible();
    const initialTrace = view.container.querySelector(".aui-working-trace");
    expect(initialTrace).toContainElement(original);
    expect(view.container.querySelector(".aui-working-answer")).toBeNull();
    state.prefixText += " Checking whether it can be transferred.";
    view.rerender(<AssistantTurnParts />);
    expect(initialTrace).toContainElement(
      await view.findByText(state.prefixText, {}, { timeout: 3000 }),
    );
    expect(view.container.querySelector(".aui-working-answer")).toBeNull();
    state.includeTool = true;
    state.answerText = "The transfer needs your approval.";
    view.rerender(<AssistantTurnParts />);
    const trace = view.container.querySelector(".aui-working-trace");
    expect(trace).toBe(initialTrace);
    expect(trace).toContainElement(view.getByText(state.prefixText));
    expect(trace).toContainElement(
      await view.findByText(state.answerText, {}, { timeout: 3000 }),
    );
    expect(view.container.querySelectorAll(".aui-working-trace")).toHaveLength(
      1,
    );
    expect(
      original.compareDocumentPosition(view.getByText(state.answerText)) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    act(() => {
      state.running = false;
      state.turnState = "complete";
    });
    view.rerender(<AssistantTurnParts />);
    expect(trace).toContainElement(view.getByText(state.prefixText));
    expect(trace).not.toContainElement(view.getByText(state.answerText));
    expect(
      view.getByText(state.answerText).closest(".aui-working-answer"),
    ).toBeTruthy();
  });

  it("keeps callback response prose inside Working until its own durable completion", () => {
    state.continuationTurnIds = ["broadcast-terminal:fixture-batch"];
    state.finalAnswerStartIndex = 1;
    state.answerText = "The pair is prepared. Awaiting your confirmation.";
    state.events = [
      { type: "turn_state_changed", turn_id: "turn-1", state: "complete" },
      {
        type: "turn_state_changed",
        turn_id: "broadcast-terminal:fixture-batch",
        state: "processing",
      },
    ];
    const view = render(<AssistantTurnParts />);
    expect(view.container.querySelector(".aui-working-answer")).toBeNull();
    expect(view.container.querySelector(".aui-working-trace")).toContainElement(
      view.getByText(state.answerText),
    );
    state.events.push({
      type: "turn_state_changed",
      turn_id: "broadcast-terminal:fixture-batch",
      state: "complete",
    });
    state.running = false;
    state.turnState = "complete";
    view.rerender(<AssistantTurnParts />);
    expect(view.container.querySelectorAll(".aui-working-answer")).toHaveLength(
      1,
    );
    expect(
      view.container.querySelector(".aui-working-answer"),
    ).toHaveTextContent(state.answerText);
  });

  it("retains trailing intermediate narration in Working and promotes only the final prose", () => {
    state.middleText = "I will prepare the next pair.";
    state.answerText = "The pair is prepared; awaiting confirmation.";
    const view = render(<AssistantTurnParts />);
    expect(view.container.querySelector(".aui-working-answer")).toBeNull();
    state.running = false;
    state.turnState = "complete";
    view.rerender(<AssistantTurnParts />);
    expect(view.container.querySelectorAll(".aui-working-answer")).toHaveLength(
      1,
    );
    expect(
      view.container.querySelector(".aui-working-answer"),
    ).toHaveTextContent(state.answerText);
    expect(view.container.querySelector(".aui-working-trace")).toContainElement(
      view.getByText(state.middleText),
    );
  });

  it("promotes a text-only reply only when the turn completes", () => {
    state.includeTool = false;
    state.answerText = "Here is the answer.";
    const view = render(<AssistantTurnParts />);
    expect(view.container.querySelector(".aui-working-trace")).toContainElement(
      view.getByText(state.answerText),
    );
    expect(view.container.querySelector(".aui-working-answer")).toBeNull();

    state.running = false;
    view.rerender(<AssistantTurnParts />);
    expect(view.container.querySelector(".aui-working-answer")).toBeNull();

    state.turnState = "complete";
    view.rerender(<AssistantTurnParts />);
    // The Working row closes in place rather than unmounting.
    const trace = view.container.querySelector(".aui-working-trace");
    expect(trace).toHaveAttribute("aria-hidden", "true");
    expect(trace).toHaveAttribute("inert");
    expect(trace).not.toContainElement(view.getByText(state.answerText));
    expect(
      view.container.querySelector(".aui-working-answer"),
    ).toHaveTextContent(state.answerText);
    expect(view.getAllByText(state.answerText)).toHaveLength(1);
  });

  it("does not infer a historical answer from a later turn's completion", () => {
    state.running = false;
    state.isLast = false;
    state.turnState = "complete";
    state.answerText = "Still drafting the answer.";
    const view = render(<AssistantTurnParts />);
    expect(view.container.querySelector(".aui-working-answer")).toBeNull();
    expect(view.container.querySelector(".aui-working-trace")).toContainElement(
      view.getByText(state.answerText),
    );
  });

  it.each([undefined, 3])(
    "shows the completed answer when a tool arrives late and the boundary is %s",
    (boundary) => {
      state.running = false;
      state.turnState = "complete";
      state.answerText = "The move on Arc is complete.";
      state.trailingTool = true;
      state.finalAnswerStartIndex = boundary;

      const view = render(<AssistantTurnParts />);
      const trace = view.container.querySelector(".aui-working-trace");
      const answer = view.getByText(state.answerText);
      expect(trace).not.toContainElement(answer);
      expect(answer.closest(".aui-working-answer")).toBeTruthy();
      expect(trace?.querySelectorAll(".aui-working-step")).toHaveLength(2);
      expect(view.getAllByText(state.answerText)).toHaveLength(1);
    },
  );

  it("keeps pre-tool commentary in the trace when no answer follows", () => {
    state.prefixText = "Checking the balance.";
    state.running = false;
    state.turnState = "complete";

    const view = render(<AssistantTurnParts />);
    expect(view.container.querySelector(".aui-working-trace")).toContainElement(
      view.getByText(state.prefixText),
    );
    expect(view.container.querySelector(".aui-working-answer")).toBeNull();
  });

  it.each(["failed", "interrupted"])(
    "keeps a stopped historical turn's notes in its trace after %s",
    (terminal) => {
      state.middleText = "Checking the receipt next.";
      state.secondTool = true;
      state.running = false;
      state.isLast = false;
      state.events = [
        { type: "turn_state_changed", turn_id: "turn-1", state: terminal },
      ];

      const view = render(<AssistantTurnParts />);
      expect(
        view.container.querySelector(".aui-working-trace"),
      ).toContainElement(view.getByText(state.middleText));
      expect(view.container.querySelector(".aui-working-answer")).toBeNull();
    },
  );

  it("places notes before and between tools in a single chronological trace", () => {
    state.prefixText = "Checking the balance.";
    state.middleText = "The balance read failed; retrying.";
    state.secondTool = true;
    state.answerText = "Withdrawal completed.";
    state.running = false;
    state.turnState = "complete";
    const view = render(<AssistantTurnParts />);
    const trace = view.container.querySelector(".aui-working-trace");
    expect(view.container.querySelectorAll(".aui-working-trace")).toHaveLength(
      1,
    );
    expect(trace?.querySelectorAll(".aui-working-note")).toHaveLength(2);
    expect(trace?.querySelectorAll(".aui-working-step")).toHaveLength(2);
    expect(trace).toContainElement(view.getByText(state.prefixText));
    expect(trace).toContainElement(view.getByText(state.middleText));
    expect(trace).not.toContainElement(view.getByText(state.answerText));
  });

  it("settles completed tool work as Worked, without a failure", () => {
    const view = render(<AssistantTurnParts />);

    act(() => {
      state.running = false;
      state.turnState = "complete";
    });
    view.rerender(<AssistantTurnParts />);

    expect(view.getByRole("button", { name: /Worked/ })).toBeTruthy();
    expect(view.container.querySelector(".text-aomi-danger")).toBeNull();
    expect(view.queryByText(/failed before it could finish/i)).toBeNull();
  });

  it.each(["failed", "interrupted"])(
    "stops Working honestly after a tool-only turn becomes %s",
    (terminal) => {
      state.running = true;
      state.turnState = "processing";
      const view = render(<AssistantTurnParts />);
      expect(view.getByRole("button", { name: /Working/ })).toBeTruthy();

      act(() => {
        state.running = false;
        state.turnState = terminal;
      });
      view.rerender(<AssistantTurnParts />);

      expect(view.queryByRole("button", { name: /Working/ })).toBeNull();
      expect(
        view.getByRole("button", {
          name: terminal === "failed" ? /Failed/ : /Stopped/,
        }),
      ).toBeTruthy();
      if (terminal === "failed") {
        expect(view.container.querySelector(".text-aomi-danger")).toBeTruthy();
        expect(
          view.getByText(/this run failed before it could finish/i),
        ).toBeTruthy();
      } else {
        expect(view.queryByText(/failed before it could finish/i)).toBeNull();
      }
    },
  );

  it("keeps partial prose and appends the failed-turn fallback", () => {
    state.running = false;
    state.turnState = "failed";
    state.answerText = "I approved the token spend.";

    const view = render(<AssistantTurnParts />);

    expect(
      view.getByText(/this run failed before it could finish/i),
    ).toBeTruthy();
  });

  it("keeps partial text in a failed trace beside the failed-turn fallback", () => {
    state.running = false;
    state.turnState = "failed";
    state.includeTool = false;
    state.answerText = "I started the request.";

    const view = render(<AssistantTurnParts />);

    expect(view.getByRole("button", { name: /Failed/ })).toBeTruthy();
    expect(view.container.querySelector(".aui-working-trace")).toContainElement(
      view.getByText(state.answerText),
    );
    expect(
      view.getByText(/this run failed before it could finish/i),
    ).toBeTruthy();
  });

  it("shows the failed-turn fallback when the turn has no usable content", () => {
    state.running = false;
    state.turnState = "failed";
    state.includeTool = false;

    const view = render(<AssistantTurnParts />);

    expect(view.queryByRole("button")).toBeNull();
    expect(
      view.getByText(/this run failed before it could finish/i),
    ).toBeTruthy();
  });

  it("defers to a following durable notice instead of duplicating fallback copy", () => {
    state.running = false;
    state.turnState = "failed";
    state.isLast = false;

    const view = render(<AssistantTurnParts />);

    expect(view.getByRole("button", { name: /Finished/ })).toBeTruthy();
    expect(view.queryByText(/failed before it could finish/i)).toBeNull();
  });

  it.each(["awaiting_action", "processing"])(
    "keeps a tool-only turn live during %s",
    (turnState) => {
      state.running = true;
      state.turnState = "processing";
      const view = render(<AssistantTurnParts />);
      state.running = false;
      state.turnState = turnState;
      view.rerender(<AssistantTurnParts />);
      expect(view.getByRole("button", { name: /Working/ })).toBeTruthy();
    },
  );

  it("stays Working from commit through wallet confirmation and callback", async () => {
    const callbackId = "broadcast-terminal:batch-1";
    state.continuationTurnIds = [callbackId];
    state.events = [
      { type: "turn_state_changed", turn_id: "turn-1", state: "complete" },
    ];
    state.running = false;
    state.turnState = "complete";
    const view = render(<AssistantTurnParts />);
    expect(view.getByRole("button", { name: /Working/ })).toBeTruthy();

    state.events = [
      ...state.events,
      { type: "turn_state_changed", turn_id: callbackId, state: "processing" },
    ];
    state.turnState = "processing";
    state.finalAnswerStartIndex = 1;
    state.answerText = "Payment confirmed.";
    view.rerender(<AssistantTurnParts />);
    expect(view.getByRole("button", { name: /Working/ })).toBeTruthy();
    const trace = view.container.querySelector(".aui-working-trace");
    const answer = await view.findByText(
      state.answerText,
      {},
      { timeout: 3000 },
    );
    expect(trace).toContainElement(answer);
    expect(view.container.querySelector(".aui-working-answer")).toBeNull();

    state.events = [
      ...state.events,
      {
        type: "message",
        turn_id: callbackId,
        message_key: `${callbackId}:response`,
        sender: "agent",
        content: state.answerText,
        is_streaming: false,
      },
      { type: "turn_state_changed", turn_id: callbackId, state: "complete" },
    ];
    state.turnState = "complete";
    view.rerender(<AssistantTurnParts />);
    expect(view.getByRole("button", { name: /Worked|Finished/ })).toBeTruthy();
    expect(view.container.querySelector(".aui-working-trace")).toBe(trace);
    expect(
      view.getByText(state.answerText).closest(".aui-working-answer"),
    ).toBeTruthy();

    // Completion remains settled when the durable projection rerenders.
    view.rerender(<AssistantTurnParts />);
    expect(view.getByRole("button", { name: /Worked|Finished/ })).toBeTruthy();
  });

  it("does not reanimate a completed turn for a later turn's processing", () => {
    state.running = true;
    state.events = [
      { type: "turn_state_changed", turn_id: "turn-1", state: "complete" },
      { type: "turn_state_changed", turn_id: "turn-2", state: "processing" },
    ];
    const view = render(<AssistantTurnParts />);
    expect(view.getByRole("button", { name: /Worked|Finished/ })).toBeTruthy();
  });

  it("keeps an older commit trace live while a later user turn runs", () => {
    state.running = false;
    state.isLast = false;
    state.turnState = "processing";
    state.continuationTurnIds = ["broadcast-terminal:batch-1"];
    state.events = [
      { type: "turn_state_changed", turn_id: "turn-1", state: "complete" },
      { type: "turn_state_changed", turn_id: "turn-2", state: "processing" },
    ];
    const view = render(<AssistantTurnParts />);
    expect(view.getByRole("button", { name: /Working/ })).toBeTruthy();

    state.events = [
      ...state.events,
      {
        type: "turn_state_changed",
        turn_id: "broadcast-terminal:batch-1",
        state: "processing",
      },
    ];
    view.rerender(<AssistantTurnParts />);
    expect(view.getByRole("button", { name: /Working/ })).toBeTruthy();

    state.events = [
      ...state.events,
      {
        type: "message",
        turn_id: "broadcast-terminal:batch-1",
        message_key: "broadcast-terminal:batch-1:response",
        sender: "agent",
        content: "Finished.",
        is_streaming: false,
      },
      {
        type: "turn_state_changed",
        turn_id: "broadcast-terminal:batch-1",
        state: "complete",
      },
    ];
    view.rerender(<AssistantTurnParts />);
    expect(view.getByRole("button", { name: /Worked/ })).toBeTruthy();
  });

  it("keeps nested callback work in one trace until the last callback settles", () => {
    const firstCallback = "broadcast-terminal:batch-a";
    const secondCallback = "broadcast-terminal:batch-b";
    state.running = false;
    state.turnState = "complete";
    state.continuationTurnIds = [firstCallback, secondCallback];
    state.middleText = "The first payment finished; approve the second.";
    state.secondTool = true;
    state.answerText = "Both payments finished.";
    state.finalAnswerStartIndex = 3;
    state.events = [
      { type: "turn_state_changed", turn_id: "turn-1", state: "complete" },
      { type: "turn_state_changed", turn_id: firstCallback, state: "complete" },
      {
        type: "turn_state_changed",
        turn_id: secondCallback,
        state: "processing",
      },
    ];
    const view = render(<AssistantTurnParts />);
    const trace = view.container.querySelector(".aui-working-trace");
    const answer = view.getByText(state.answerText);
    expect(view.container.querySelectorAll(".aui-working-trace")).toHaveLength(
      1,
    );
    expect(view.getByRole("button", { name: /Working/ })).toBeTruthy();
    expect(trace?.querySelectorAll(".aui-working-step")).toHaveLength(2);
    expect(trace).toContainElement(view.getByText(state.middleText));
    expect(trace).toContainElement(answer);
    expect(view.container.querySelector(".aui-working-answer")).toBeNull();

    state.events = [
      ...state.events,
      {
        type: "message",
        turn_id: secondCallback,
        message_key: `${secondCallback}:response`,
        sender: "agent",
        content: state.answerText,
        is_streaming: false,
      },
      {
        type: "turn_state_changed",
        turn_id: secondCallback,
        state: "complete",
      },
    ];
    view.rerender(<AssistantTurnParts />);
    expect(view.getByRole("button", { name: /Worked/ })).toBeTruthy();
    expect(view.container.querySelector(".aui-working-trace")).toBe(trace);
    expect(
      view.getByText(state.answerText).closest(".aui-working-answer"),
    ).toBeTruthy();
  });

  it("keeps crypto read tools in the trace without inserting answer cards", () => {
    const result = turnParts({
      messageId: "turn:turn-promoted",
      metadata: { aomiTurnState: "complete" },
      running: false,
      isLast: true,
      turnState: "complete",
      events: [],
      taskRuns: {},
      content: [
        {
          type: "tool-call",
          toolCallId: "call-holdings",
          toolName: "portfolio_read",
          args: { view: "holdings" },
          argsText: '{"view":"holdings"}',
          result: {
            view: "holdings",
            chain_id: 8453,
            chain_name: "Base",
            holder: "0x1111111111111111111111111111111111111111",
            items: [
              {
                token_address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
                symbol: "USDC",
                balance: "100",
                value_usd: "100",
              },
            ],
          },
        } satisfies ToolCallMessagePart,
        {
          type: "tool-call",
          toolCallId: "call-read",
          toolName: "evm_call",
          args: {},
          argsText: "{}",
          result: { raw: "0x1" },
        } satisfies ToolCallMessagePart,
        { type: "text", text: "You hold 100 USDC on Base." },
      ],
    });

    expect(result.traceItems.length).toBe(2);
    expect(result).not.toHaveProperty("promotedParts");
    expect(result.answerParts).toHaveLength(1);
  });

  it("opens the existing Activity review without inline approval controls", () => {
    state.reviewing = true;
    const view = render(<AssistantTurnParts />);
    fireEvent.click(view.getByRole("button", { name: "Review in Activity" }));
    expect(state.setOpen).toHaveBeenCalledWith(true);
    expect(view.queryByRole("button", { name: /approve|reject/i })).toBeNull();
    state.isLast = false;
    view.rerender(<AssistantTurnParts />);
    expect(view.queryByText("Review in Activity")).toBeNull();
  });

  it("does not ask for a signature between question expiry and turn settlement", () => {
    state.turnState = "awaiting_action";
    state.events = [
      {
        type: "turn_state_changed",
        turn_id: "turn-1",
        state: "awaiting_action",
      },
      {
        type: "action",
        turn_id: "turn-1",
        state: "expired",
        request: { type: "user_input" },
      },
    ];
    const view = render(<AssistantTurnParts />);
    expect(view.queryByText("To sign")).toBeNull();
    expect(view.getByText("Working")).toBeInTheDocument();
    state.pendingActions = [{ turn_id: "turn-1", request: { type: "sign" } }];
    view.rerender(<AssistantTurnParts />);
    expect(view.getByText("To sign")).toBeInTheDocument();
  });

  it("adds a late explanation to the open trace without settling the question", async () => {
    state.turnState = "awaiting_action";
    state.events = [
      {
        type: "turn_state_changed",
        turn_id: "turn-1",
        state: "awaiting_action",
      },
    ];
    state.pendingActions = [
      {
        type: "action",
        turn_id: "turn-1",
        state: "pending",
        request: { type: "user_input", kind: "form" },
      },
    ];
    const view = render(<AssistantTurnParts />);
    expect(view.getByText("Waiting for your input")).toBeInTheDocument();
    state.answerText = "The name alone is ambiguous.";
    view.rerender(<AssistantTurnParts />);
    const explanation = await view.findByText(state.answerText);
    expect(explanation).toBeVisible();
    expect(explanation.closest(".aui-working-note")).toBeInTheDocument();
    expect(view.container.querySelector(".aui-working-answer")).toBeNull();
    expect(view.getByText("Waiting for your input")).toBeInTheDocument();
  });

  it("shows 'Waiting for your input' instead of 'To sign' when awaiting a user_input action", () => {
    state.running = false;
    state.turnState = "awaiting_action";
    state.events = [
      {
        type: "turn_state_changed",
        turn_id: "turn-1",
        state: "awaiting_action",
      },
    ];
    state.pendingActions = [
      {
        type: "action",
        id: "act_ui_wait_1",
        turn_id: "turn-1",
        revision: 1,
        state: "pending",
        request: {
          type: "user_input",
          call_id: "call-1",
          kind: "options",
          prompt: "Pick route",
          multi_select: false,
          options: [{ id: "best", label: "Best price" }],
        },
      },
    ];

    const view = render(<AssistantTurnParts />);
    expect(view.getByText("Waiting for your input")).toBeInTheDocument();
    expect(view.queryByText("To sign")).not.toBeInTheDocument();
  });
});

it("keeps earlier work under one child when it resumes, without folding across a note", () => {
  const calls = ["first", "retry", "last"];
  const tasks = calls.map((id) => ({
    type: "tool-call" as const,
    toolName: "task",
    toolCallId: id,
    argsText: "{}",
    args: {
      tasks: [{ label: id === "retry" ? null : "Prepare Fluid withdrawal" }],
    },
    result: {
      results: [
        { agent_id: "fluid", status: id === "first" ? "failed" : "completed" },
      ],
    },
  }));
  const events = calls.flatMap((id, index) => {
    const base = {
      agent_id: "fluid",
      call_id: id + ":1",
      turn_id: "t",
      occurred_at: 100 + index,
    };
    return [
      {
        ...base,
        type: "task_started",
        label: index === 1 ? null : "Prepare Fluid withdrawal",
      },
      {
        ...base,
        type: "task_completed",
        status: index === 0 ? "failed" : "completed",
        message: id,
        duration_ms: 1000,
      },
    ];
  }) as unknown as import("@aomi-labs/client").Event[];
  const input = {
    messageId: "turn:t",
    metadata: undefined,
    content: tasks,
    running: false,
    isLast: false,
    turnState: "complete",
    events,
    taskRuns: {},
  };
  const placeholder = {
    ...input,
    messageId: "placeholder",
    content: [],
    running: true,
    isLast: true,
    turnState: "processing",
    taskRuns: selectTaskRuns(events),
  };
  expect(turnParts(placeholder).traceItems).toEqual([]);
  expect(turnParts(placeholder).traceTurnId).toBeUndefined();
  expect(turnParts({ ...placeholder, activeTurnId: "next" }).traceTurnId).toBe(
    "next",
  );
  expect(
    turnParts({ ...placeholder, messageId: "turn:next", activeTurnId: "t" })
      .traceTurnId,
  ).toBe("next");
  expect(
    turnParts({ ...placeholder, activeTurnId: "next" }).traceItems,
  ).toEqual([]);
  expect(
    turnParts({ ...placeholder, messageId: "turn:next" }).traceItems,
  ).toEqual([]);
  expect(
    turnParts({ ...placeholder, activeTurnId: "t" }).traceItems,
  ).toHaveLength(1);
  expect(turnParts(input).traceItems).toMatchObject([
    {
      kind: "agent",
      run: {
        status: "completed",
        label: "Prepare Fluid withdrawal",
        message: "last",
        durationMs: 3000,
        earlier: [
          { callId: "first:1", message: "first" },
          { callId: "retry:1", message: "retry" },
        ],
        steps: [],
      },
    },
  ]);
  expect(
    turnParts({
      ...input,
      content: [
        tasks[0]!,
        { type: "text", text: "Trying again" },
        ...tasks.slice(1),
      ],
    }).traceItems.map((x) => x.kind),
  ).toEqual(["agent", "note", "agent"]);
});

it("rests the mark when a quick reply gets its id and its answer at once", () => {
  state.includeTool = false;
  state.messageId = "placeholder";
  const row = () => (
    <AssistantMessageRow showMark>
      <AssistantTurnParts />
    </AssistantMessageRow>
  );
  const view = render(row());
  const mark = () =>
    view.container
      .querySelector(".aui-assistant-message-row > .aui-living-mark")!
      .getAttribute("data-state");
  expect(mark()).toBe("work");
  Object.assign(state, {
    messageId: "turn:turn-1",
    running: false,
    turnState: "complete",
    answerText: "Hey!",
  });
  view.rerender(row());
  expect(mark()).toBe("idle");
});
