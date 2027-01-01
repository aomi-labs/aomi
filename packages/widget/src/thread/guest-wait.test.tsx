import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  AssistantRuntimeProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
} from "@assistant-ui/react";
import { selectTaskRuns } from "@aomi-labs/react";
import type { Event, TurnState } from "@aomi-labs/client";
import {
  logicalTurnRunning,
  projectRuntimeMessages,
} from "../../../react/src/runtime/message-projection";

const runtime = vi.hoisted(() => ({
  events: [] as Event[],
  pendingActions: [] as unknown[],
  turnState: "processing" as TurnState,
  isStopping: false,
  cancelGeneration: vi.fn(),
}));
const track = vi.hoisted(() => ({ layers: [] as unknown[] }));
vi.mock("@aomi-labs/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/react")>()),
  useOptionalAomiRuntime: () => runtime,
  useThreadTaskRuns: () => selectTaskRuns(runtime.events),
}));
vi.mock("@/frame/guided/trail", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/frame/guided/trail")>();
  return {
    ...actual,
    waitingTrail: (trail: Parameters<typeof actual.waitingTrail>[0]) => {
      track.layers.push(trail);
      return actual.waitingTrail(trail);
    },
  };
});

import { OnboardingContext, type Onboarding } from "@/frame/onboarding";
import { AssistantTurnParts } from "./assistant-turn-parts";
import {
  PRIVATE,
  RESULT,
  turn,
  WAIT,
  type StepName,
} from "./guest-wait.fixture";

const onboarding: Onboarding = {
  suggestions: [],
  refresh: () => {},
  onAdvance: () => {},
  onInvite: () => {},
};
const AssistantMessage = () => (
  <MessagePrimitive.Root>
    <AssistantTurnParts />
  </MessagePrimitive.Root>
);
function Page({ guest = true }: { guest?: boolean }) {
  const messages = projectRuntimeMessages(
    runtime.events,
    undefined,
    [],
    undefined,
  );
  const thread = useExternalStoreRuntime({
    messages,
    isRunning: logicalTurnRunning(runtime.events, messages, runtime.turnState),
    onNew: async () => {},
    convertMessage: (message) => message,
  });
  return (
    <OnboardingContext.Provider value={guest ? onboarding : undefined}>
      <AssistantRuntimeProvider runtime={thread}>
        <ThreadPrimitive.Root>
          <ThreadPrimitive.Messages
            components={{ UserMessage: () => null, AssistantMessage }}
          />
        </ThreadPrimitive.Root>
      </AssistantRuntimeProvider>
    </OnboardingContext.Provider>
  );
}

const from = Date.now() - 60_000;
function at(names: readonly StepName[], state: TurnState = "processing") {
  runtime.events = turn(names, from);
  runtime.turnState = state;
}
function show(names: readonly StepName[], state?: TurnState) {
  at(names, state);
  const view = render(<Page />);
  return {
    ...view,
    next(names: readonly StepName[], state?: TurnState) {
      at(names, state);
      view.rerender(<Page />);
    },
  };
}
const trace = () => document.querySelector<HTMLElement>(".aui-working-trace")!;
const head = () =>
  trace().querySelector<HTMLElement>(".aui-working-trace-header")!;
const line = (name: RegExp) => within(trace()).getByRole("button", { name });
const room = () =>
  document.querySelector("[data-kind=waiting] .aomi-guided-room");
/** The pearls on the track: "o" for a finished step, "x" for a failed one. */
const pearls = () =>
  (track.layers.at(-1) as { marks: { failed: boolean }[] }).marks
    .map(({ failed }) => (failed ? "x" : "o"))
    .join("");

beforeEach(() => {
  Object.assign(runtime, { pendingActions: [], isStopping: false });
  runtime.cancelGeneration.mockReset();
  track.layers = [];
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows the real trace while a guest waits, once, with one clock and one Stop", async () => {
  const view = show(["sent", "started"]);
  expect(head()).toHaveTextContent("Working");
  expect(room()).toBeTruthy();
  expect(pearls()).toBe("");
  view.next(["sent", "started", "note", "reading"]);
  expect(pearls()).toBe("");
  view.next(WAIT);
  expect(document.querySelectorAll(".aui-working-trace")).toHaveLength(1);
  expect(screen.getAllByLabelText("Working time")).toHaveLength(1);
  expect(
    await screen.findAllByText(
      "I will read the vault first, then compare rates.",
      {},
      { timeout: 3000 },
    ),
  ).toHaveLength(1);
  // The contract, the market and two child steps, of which one failed.
  expect(pearls()).toBe("ooox");
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(runtime.cancelGeneration).toHaveBeenCalledOnce();
  runtime.isStopping = true;
  view.rerender(<Page />);
  const stopping = screen.getByRole("button", { name: "Stopping" });
  expect(stopping).toBeDisabled();
  fireEvent.click(stopping);
  expect(runtime.cancelGeneration).toHaveBeenCalledOnce();
});

it("opens to what was read, where, and what the subtask did", () => {
  show([...WAIT, "childDone"]);
  fireEvent.click(line(/^Checked USDC lending rates/));
  fireEvent.click(line(/^Checked vault assets/));
  expect(trace()).toHaveTextContent("totalAssets()");
  expect(trace()).toHaveTextContent("Steakhouse USDC");
  fireEvent.click(line(/Compare lending rates/));
  const child = trace().querySelector<HTMLElement>(".aui-working-agent")!;
  expect(child).toHaveTextContent("Checked Aave USDC reserve");
  fireEvent.click(within(child).getByRole("button", { name: /rate history/ }));
  expect(child).toHaveTextContent("No data for this pool");
  expect(within(child).getByRole("link", { name: /Aave/ })).toBeVisible();
});

it("keeps the same trace and what was opened when the answer arrives", () => {
  const view = show(WAIT);
  fireEvent.click(line(/Compare lending rates/));
  const before = trace();
  view.next(RESULT, "complete");
  expect(trace()).toBe(before);
  expect(room()).toBeNull();
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  expect(head()).toHaveTextContent(/Worked for .* · 4 steps/);
  expect(head()).toHaveAttribute("aria-expanded", "false");
  const answer = screen.getByRole("heading", {
    name: "Morpho pays more than Aave today",
  });
  expect(
    before.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.click(head());
  expect(head()).toHaveAttribute("aria-expanded", "true");
  expect(line(/Compare lending rates/)).toHaveAttribute(
    "aria-expanded",
    "true",
  );
});

it("has the finished trace folded after a reload, and opens it again", () => {
  show(RESULT, "complete");
  expect(room()).toBeNull();
  expect(head()).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(head());
  expect(line(/Compare lending rates/)).toBeVisible();
  expect(line(/^Checked USDC lending rates/)).toBeVisible();
});

it("puts finished steps back on the track after a reload in the middle", () => {
  show(WAIT);
  expect(pearls()).toBe("ooox");
});

it("never shows a prompt, a raw request or a raw answer", () => {
  const view = show([...WAIT, "childDone", "task", "plain"]);
  const openAll = () => {
    for (let i = 0; i < 4; i++)
      for (const button of trace().querySelectorAll<HTMLElement>(
        'button[aria-expanded="false"]',
      ))
        fireEvent.click(button);
  };
  openAll();
  expect(document.body.textContent).not.toContain(PRIVATE);
  // It has nothing decoded, so it is a line and not a disclosure.
  expect(line(/protocol_overview/)).toBeDisabled();
  view.next([...RESULT.slice(0, -2), "plain", "reply", "complete"], "complete");
  openAll();
  expect(document.body.innerHTML).not.toContain(PRIVATE);
});

it("still opens the raw request in ordinary chat", () => {
  at(["sent", "started", "plain", "reply", "complete"], "complete");
  render(<Page guest={false} />);
  expect(document.querySelector("[data-kind=trace]")).toBeNull();
  fireEvent.click(head());
  fireEvent.click(line(/protocol_overview/));
  expect(trace()).toHaveTextContent(PRIVATE);
});

it("does not repeat a single step under its own line", () => {
  show(["sent", "started", "contract"]);
  fireEvent.click(line(/Checked vault assets/));
  expect(screen.getAllByText("Checked vault assets")).toHaveLength(1);
  expect(trace()).toHaveTextContent("totalAssets()");
});

it("joins a retried subtask on one line, with a ring for the failed try", () => {
  show([
    "sent",
    "started",
    "contract",
    "childStart",
    "childFailed",
    "taskFailed",
    "retry",
    "retryDone",
    "taskRetried",
  ]);
  expect(trace().querySelectorAll(".aui-working-agent")).toHaveLength(1);
  expect(pearls()).toBe("oxo");
});

it.each([
  ["failed", "Failed"],
  ["interrupted", "Stopped"],
] as const)("keeps the trace open when the turn is %s", (state, label) => {
  const view = show(WAIT);
  const before = trace();
  view.next([...WAIT, state], state);
  expect(trace()).toBe(before);
  expect(head()).toHaveTextContent(label);
  expect(head()).toHaveAttribute("aria-expanded", "true");
  expect(room()).toBeNull();
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  expect(document.body.textContent!.includes("This run failed")).toBe(
    state === "failed",
  );
});

it("rests while it waits for the guest, and goes on in the same trace", () => {
  const view = show(WAIT);
  const before = trace();
  runtime.pendingActions = [
    { turn_id: "turn-1", request: { type: "user_input" } },
  ];
  view.next([...WAIT, "asking"], "awaiting_action");
  expect(trace()).toBe(before);
  expect(head()).toHaveTextContent("Waiting for your input");
  expect(room()).toBeNull();
  // The question needs the page. The guest can still open the trace.
  expect(head()).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(head());
  expect(head()).toHaveAttribute("aria-expanded", "true");
  runtime.pendingActions = [];
  view.next([...WAIT, "asking", "started"]);
  expect(trace()).toBe(before);
  expect(head()).toHaveAttribute("aria-expanded", "true");
  expect(room()).toBeTruthy();
  expect(pearls()).toBe("ooox");
});

/** A turn that asks: each text is Aomi's own, "ask" and "answer" one question. */
function asks(
  ...script: (readonly ["say" | "ask" | "answer", string] | StepName)[]
) {
  const request = { type: "user_input", kind: "options", prompt: "Which?" };
  const body = (entry: readonly [string, string]) => {
    const [kind, value] = entry;
    if (kind === "say")
      return [
        {
          type: "message",
          sender: "agent",
          content: value,
          message_key: value,
        },
      ];
    const call = { ...request, call_id: value, options: [] };
    const action = { type: "action", id: value, revision: 1, request: call };
    if (kind === "answer")
      return [
        {
          ...action,
          state: "completed",
          result: { status: "user_input", value: { selected: "a" } },
        },
        { type: "turn_state_changed", state: "processing" },
      ];
    return [
      {
        type: "message",
        sender: "agent",
        content: "",
        tool_call_id: value,
        tool_name: "ask_user",
        tool_arguments: { note: PRIVATE },
        tool_result: ["ask_user", JSON.stringify(call)],
      },
      { ...action, state: "pending", result: null },
      { type: "turn_state_changed", state: "awaiting_action" },
    ];
  };
  const bodies = script.flatMap((entry): object[] =>
    typeof entry === "string" ? turn([entry], from) : body(entry),
  );
  runtime.events = bodies.map((event, index) => ({
    turn_id: "turn-1",
    occurred_at: from + index * 2000,
    ...event,
    sequence: index + 1,
    event_id: `event-${index + 1}`,
  })) as unknown as Event[];
  const last = script.findLast((entry) => entry[0] === "ask");
  runtime.pendingActions = [
    { id: last![1], turn_id: "turn-1", request: { type: "user_input" } },
  ];
  runtime.turnState = "awaiting_action";
}
const advice = () => document.querySelector<HTMLElement>(".aomi-guided-advice");

it("keeps what Aomi wrote before a question on the page, outside the folded trace", () => {
  asks(
    "sent",
    "started",
    "contract",
    ["say", "I lean **long**."],
    ["ask", "q1"],
  );
  const view = render(<Page />);
  expect(advice()).toHaveTextContent(/^I lean long\.$/);
  expect(trace()).not.toContainElement(advice());
  expect(head()).toHaveAttribute("aria-expanded", "false");
  // The steps stay behind their line, and the words are there only once.
  fireEvent.click(head());
  expect(trace()).toHaveTextContent("vault assets");
  expect(trace()).not.toHaveTextContent("I lean long");
  expect(document.body).not.toHaveTextContent(PRIVATE);
  view.unmount();
  render(<Page guest={false} />);
  expect(advice()).toBeNull();
});

it("shows with a question only what was written since the last answer", () => {
  const first = [
    "sent",
    "started",
    ["say", "I lean long."],
    ["ask", "q1"],
  ] as const;
  asks(...first, ["answer", "q1"], "contract", ["ask", "q2"]);
  const view = render(<Page />);
  expect(advice()).toBeNull();
  asks(...first, ["answer", "q1"], ["say", "Start small."], "contract", [
    "ask",
    "q2",
  ]);
  view.rerender(<Page />);
  expect(advice()).toHaveTextContent(/^Start small\.$/);
});

it("cuts long advice, and opens the rest in place until the next question", () => {
  const height = vi
    .spyOn(Element.prototype, "scrollHeight", "get")
    .mockReturnValue(400);
  try {
    const first = ["sent", "started", ["say", "Long."], ["ask", "q1"]] as const;
    asks(...first);
    const view = render(<Page />);
    const more = () => screen.getByRole("button", { name: "Read more" });
    expect(more()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(more());
    expect(advice()).toHaveAttribute("data-open");
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(advice()).not.toHaveAttribute("data-open");
    fireEvent.click(more());
    asks(...first, ["answer", "q1"], ["say", "Longer."], ["ask", "q2"]);
    view.rerender(<Page />);
    expect(more()).toBeVisible();
    height.mockReturnValue(0);
    asks("sent", "started", ["say", "Short."], ["ask", "q3"]);
    view.rerender(<Page />);
    expect(screen.queryByRole("button", { name: "Read more" })).toBeNull();
  } finally {
    height.mockRestore();
  }
});

it("folds for the answer while the guest reads a step, and focus moves to its line", () => {
  const view = show(WAIT);
  const step = trace().querySelector<HTMLElement>(
    ".aui-working-trace-body button",
  )!;
  fireEvent.pointerOver(step, { pointerType: "mouse" });
  act(() => step.focus());
  view.next(RESULT, "complete");
  expect(head()).toHaveAttribute("aria-expanded", "false");
  expect(head()).toHaveFocus();
  fireEvent.click(head());
  expect(head()).toHaveAttribute("aria-expanded", "true");
});

it("says when nothing has come for a while, and stays the same trace after a reconnect", () => {
  vi.useFakeTimers({ now: Date.now() });
  try {
    const view = show(WAIT);
    const before = trace();
    act(() => vi.advanceTimersByTime(9000));
    expect(head()).toHaveTextContent("taking a bit longer");
    // The whole turn is delivered again.
    view.next(WAIT);
    expect(trace()).toBe(before);
    expect(pearls()).toBe("ooox");
  } finally {
    vi.useRealTimers();
  }
});
