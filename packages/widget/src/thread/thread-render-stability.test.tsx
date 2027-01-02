import {
  act,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { useEffect, useMemo, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AssistantRuntimeProvider,
  ComposerPrimitive,
  useExternalStoreRuntime,
  useMessage,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import {
  AomiRuntimeApiProvider,
  useOptionalAomiRuntime,
  type AomiRuntimeApi,
} from "@aomi-labs/react";
import { AomiFrame } from "@/frame/aomi-frame";
import { OnboardingContext, type Onboarding } from "@/frame/onboarding";
import { testIds } from "@/test-ids";

const work = vi.hoisted(() => ({ catalog: vi.fn(), row: vi.fn() }));
vi.mock("@aomi-labs/react", async (importOriginal) => {
  const original = await importOriginal<typeof import("@aomi-labs/react")>();
  return {
    ...original,
    // This standalone fixture also covers a missing runtime; preserve real
    // runtime subscriptions and task selection when it is present.
    useThreadTaskRuns: () => {
      const runtime = original.useOptionalAomiRuntime();
      return original.selectTaskRuns(runtime?.events ?? []);
    },
  };
});
vi.mock("./assistant-message-row", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("./assistant-message-row")>();
  return {
    AssistantMessageRow: (
      props: Parameters<typeof original.AssistantMessageRow>[0],
    ) => {
      work.row();
      return <original.AssistantMessageRow {...props} />;
    },
  };
});
vi.mock("./trace-attribution", () => ({
  TraceAttributionProvider: ({ children }: { children: ReactNode }) => {
    work.catalog();
    return children;
  },
}));
vi.mock("@/controls/payment-required-gate", () => ({
  PaymentRequiredGate: () => null,
  CreditNotice: (props: { guestAllowanceExhausted?: boolean }) => (
    <button>{props.guestAllowanceExhausted ? "Sign in" : "Add funds"}</button>
  ),
}));
vi.mock("@/controls/agent-indicator", () => ({
  AgentIndicator: () => null,
  AgentLogo: () => null,
  useAgentIdentity: () => null,
}));
vi.mock("@/controls/safety-select", () => ({
  ThreadSafetyProvider: ({ children }: { children: ReactNode }) => children,
  useThreadSafety: () => null,
}));
vi.mock("@/composer/capability-composer/provider", () => ({
  CapabilityComposerProvider: ({ children }: { children: ReactNode }) =>
    children,
  useCapabilityComposer: () => ({
    prepareSubmit: () => {},
    hintsEnabled: false,
  }),
}));
vi.mock("@/composer/capability-composer/catalog", () => ({
  useCapabilityCatalog: () => [],
}));
vi.mock("@/composer/capability-composer/input", () => ({
  CapabilityMentionInput: ({
    reply,
    placeholder,
  }: {
    placeholder?: string;
    reply?: import("@/composer/question/question-dock").QuestionReply;
  }) =>
    reply ? (
      <input
        aria-label="Reply"
        value={reply.value}
        onChange={(e) => reply.setText(e.target.value)}
      />
    ) : (
      <ComposerPrimitive.Input placeholder={placeholder} />
    ),
}));
vi.mock("./assistant-turn-parts", () => ({
  AssistantTurnParts: () => {
    const text = useMessage((message) =>
      message.content
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join(""),
    );
    return <span>{text}</span>;
  },
}));
vi.mock("./capability-message-text", () => ({
  CapabilityMessageText: () => {
    const text = useMessage((message) =>
      message.content
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join(""),
    );
    return <span>{text}</span>;
  },
}));
vi.mock("@/sidebar/activity/activity-sidebar", () => ({
  ActivitySidebar: () => {
    const runtime = useOptionalAomiRuntime();
    return (
      <div data-testid="live-activity">
        {runtime?.turnState}/{runtime?.events.length}
      </div>
    );
  },
}));

const identity = (message: ThreadMessageLike) => message;
const onNew = vi.fn(async () => {});
const history: ThreadMessageLike[] = [
  {
    id: "history",
    role: "assistant",
    content: [{ type: "text", text: "Saved answer" }],
  },
];
function Fixture({
  api,
  messages = history,
  loading = false,
  sendDisabled = false,
  welcome,
}: {
  api: AomiRuntimeApi | null;
  messages?: ThreadMessageLike[];
  loading?: boolean;
  sendDisabled?: boolean;
  welcome?: {
    welcomeTitle?: string;
    suggestions?: string[];
    placeholder?: string;
  };
}) {
  const native = useExternalStoreRuntime({
    messages,
    isLoading: loading,
    isRunning: api?.isRunning ?? false,
    onCancel: async () => {},
    onNew,
    convertMessage: identity,
  });
  useEffect(() => {
    native.thread.composer.setText("Ready draft");
  }, [native]);
  const composer = useMemo(
    () => <AomiFrame.Composer sendDisabled={sendDisabled} {...welcome} />,
    [sendDisabled, welcome],
  );
  return (
    <AomiRuntimeApiProvider value={api}>
      <AssistantRuntimeProvider runtime={native}>
        {composer}
      </AssistantRuntimeProvider>
    </AomiRuntimeApiProvider>
  );
}
const api = (patch: Partial<AomiRuntimeApi> = {}) =>
  ({
    events: [],
    pendingActions: [],
    notifications: [],
    isStopping: false,
    // The dot covers the send until the backend accepts it.
    isSubmitting: true,
    turnState: "complete",
    cancelGeneration: () => {},
    ...patch,
  }) as AomiRuntimeApi;

const originalScrollTo = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "scrollTo",
);
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  onNew.mockClear();
  work.catalog.mockClear();
  work.row.mockClear();
  Object.defineProperty(HTMLElement.prototype, "scrollTo", {
    configurable: true,
    value() {},
  });
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  if (originalScrollTo)
    Object.defineProperty(HTMLElement.prototype, "scrollTo", originalScrollTo);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});
const pendingResponse = (): ThreadMessageLike[] => [
  {
    id: "live",
    role: "assistant",
    content: [],
    status: { type: "running" },
  },
];

function guestThread(suggestions: Onboarding["suggestions"]) {
  const onboarding: Onboarding = {
    suggestions,
    refresh: vi.fn(),
    onAdvance: vi.fn(),
    onInvite: vi.fn(),
    onSuggestion: vi.fn(),
  };
  const page = (messages: ThreadMessageLike[]) => (
    <OnboardingContext.Provider value={onboarding}>
      <Fixture api={api({ isSubmitting: false })} messages={messages} />
    </OnboardingContext.Provider>
  );
  const view = render(page([]));
  return { ...view, onboarding, page };
}

function expectMessage(text: string) {
  return waitFor(() =>
    expect(onNew).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        role: "user",
        content: [{ type: "text", text }],
      }),
    ),
  );
}

describe("guest story selection", () => {
  const question = "How will ETH respond to the buyback?";
  const story = {
    label: "Whale buys back ETH",
    prompt: question + " Ask my view first, then help me decide.",
    url: "https://news.example/eth",
    context: "ETH $1,533.83",
    source: "DefiLlama · 2026-12-28 14:37 UTC",
    askView: true as const,
  };

  const card = `${story.label}. ${question}`;

  function open(suggestion: Onboarding["suggestions"][number] = story) {
    const view = guestThread([suggestion]);
    const click = (name: string) =>
      fireEvent.click(view.getByRole("button", { name }));
    const openStory = view.getByRole("button", { name: card });
    expect(openStory.closest("[data-scene]")).toHaveAttribute(
      "data-scene",
      "home",
    );
    expect(openStory).toHaveTextContent(question);
    expect(openStory).not.toHaveTextContent("Ask my view first");
    fireEvent.click(openStory);
    return { ...view, click, openStory };
  }

  it.each([
    ["Bullish", "My view: Bullish"],
    ["Skip", "Skip my view. Just show me the facts."],
    [
      "Help me decide",
      "Help me decide. Explain the case for and against with sources, then ask for my view.",
    ],
  ])(
    "waits for %s and sends the story and answer exactly once",
    async (choice, answer) => {
      const view = open();
      expect(view.getByRole("group", { name: question })).toBeVisible();
      const other = view.getByRole("button", { name: "Bearish" });
      expect(other).toBeEnabled();
      expect(view.queryByText(/Ask my view first/)).toBeNull();
      expect(onNew).not.toHaveBeenCalled();
      expect(other.closest("[data-scene]")).toHaveAttribute(
        "data-scene",
        "result",
      );
      expect(view.onboarding.onSuggestion).not.toHaveBeenCalled();
      view.click(choice);
      fireEvent.click(other);
      await expectMessage(
        [
          question,
          `Story: “${story.label}” ${story.url}`,
          `Figure: ${story.context} · ${story.source}`,
          answer,
        ].join("\n\n"),
      );
      expect(view.onboarding.onSuggestion).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps the active story across an exchange, and sends only its context", async () => {
    const suggestions = Array.from({ length: 5 }, (_, i) => ({
      label: `Market ${i}`,
      prompt: `What changed in ${i}?`,
      url: `https://news.example/${i}`,
      context: `Price ${i}`,
      source: "Public source",
    }));
    const view = guestThread(suggestions);
    fireEvent.keyDown(
      view.getByRole("button", { name: "Market 0. What changed in 0?" }),
      { key: "ArrowLeft" },
    );
    const name = "Market 4. What changed in 4?";
    const text =
      "What changed in 4?\n\nStory: “Market 4” https://news.example/4\n\nFigure: Price 4 · Public source";
    fireEvent.click(view.getByRole("button", { name }));
    await expectMessage(text);
    view.rerender(
      view.page([{ id: "question", role: "user", content: text }, ...history]),
    );
    fireEvent.click(await view.findByRole("button", { name: "Back" }));
    expect(await view.findByRole("button", { name })).toBeVisible();
    expect(onNew).toHaveBeenCalledOnce();
  });

  it("keeps the card a visitor turned to when stories arrive around it", async () => {
    const questions = [1, 2, 3].map((i) => ({
      label: `Topic ${i}`,
      prompt: `Question ${i}?`,
    }));
    const view = guestThread(questions);
    const front = () => view.container.querySelector(".aomi-guided-act")!;
    fireEvent.keyDown(front(), { key: "ArrowRight" });
    view.onboarding.suggestions = [story, ...questions];
    view.rerender(view.page([]));
    // The dial has come to rest and the story is on it.
    await waitFor(
      () =>
        expect(view.getByText(story.label, { selector: "em" })).toBeTruthy(),
      { timeout: 3000 },
    );
    expect(front()).toHaveTextContent("Question 2?");
    fireEvent.click(front());
    await expectMessage("Question 2?");
  });

  it("offers editable starters and one retry when no story loaded", async () => {
    const view = guestThread([]);
    for (const text of [
      "Can I try a small perp?",
      "Check a prediction market",
      "Compare lending rates",
      "Get a spot quote",
    ]) {
      const front = view.container.querySelector(".aomi-guided-act")!;
      // One beside the headline only turns the dial. The one in front fills.
      if (front.textContent !== text)
        fireEvent.click(view.getByText(text, { selector: "em" }));
      expect(front).toHaveTextContent(text);
      fireEvent.click(front);
      await waitFor(() => expect(view.getByRole("textbox")).toHaveValue(text));
    }
    fireEvent.click(view.getByRole("button", { name: "Try again" }));
    expect(view.onboarding.refresh).toHaveBeenCalledOnce();
    expect(view.getByRole("textbox")).toHaveValue("Get a spot quote");
    expect(onNew).not.toHaveBeenCalled();
  });

  it("goes back without a turn and leaves free input untouched", async () => {
    const view = open();
    view.click("Back");
    expect(view.queryByRole("button", { name: "Back" })).toBeNull();
    expect(onNew).not.toHaveBeenCalled();
    view.click(card);
    const draft = "Ask my view first, then help me decide.";
    fireEvent.change(view.getByRole("textbox"), { target: { value: draft } });
    fireEvent.submit(view.getByTestId(testIds.composer));
    await expectMessage(draft);
    expect(view.onboarding.onSuggestion).not.toHaveBeenCalled();
  });

  it("sends an ordinary question directly and only once", async () => {
    const view = open({ ...story, askView: undefined, prompt: question });
    fireEvent.click(view.openStory);
    await expectMessage(expect.stringContaining(question));
  });
});

describe("thread rendering under live runtime updates", () => {
  it("keeps the defaults and lets hosts replace or hide welcome prompts", () => {
    const view = render(<Fixture api={null} messages={[]} />);
    expect(view.getByText("What should happen on-chain?")).toBeVisible();
    expect(
      view.getByPlaceholderText("Ask Aomi to swap, bridge, send, or deploy…"),
    ).toBeVisible();
    expect(
      view.getByRole("button", {
        name: "Swap 0.5 ETH to USDC at the best rate",
      }),
    ).toBeVisible();
    view.rerender(
      <Fixture
        api={null}
        messages={[]}
        welcome={{
          welcomeTitle: "Need help?",
          placeholder: "Ask us…",
          suggestions: ["Show my activity"],
        }}
      />,
    );
    expect(view.getByText("Need help?")).toBeVisible();
    expect(view.getByPlaceholderText("Ask us…")).toBeVisible();
    expect(
      view.getByRole("button", { name: "Show my activity" }),
    ).toBeVisible();
    expect(view.queryByText("Swap 0.5 ETH to USDC")).toBeNull();
    view.rerender(
      <Fixture api={null} messages={[]} welcome={{ suggestions: [] }} />,
    );
    expect(
      view.container.querySelector(".aui-thread-welcome-suggestions"),
    ).toBeNull();
    view.rerender(<Fixture api={null} welcome={{ placeholder: "Ask us…" }} />);
    expect(view.getByPlaceholderText("Ask us…")).toBeVisible();
  });

  it("renders the first guest exchange while the native message store synchronizes", async () => {
    const view = guestThread([]);
    const { onboarding, page: renderThread } = view;
    const input = view.getByRole("textbox");
    const question: ThreadMessageLike = {
      id: "question",
      role: "user",
      content: "My question",
    };
    view.rerender(renderThread([question]));
    expect(await view.findByText("My question")).toBeVisible();
    view.rerender(renderThread([question, ...history]));
    expect(await view.findByText("Saved answer")).toBeVisible();
    expect(view.getByTestId(testIds.messageList)).toHaveAttribute(
      "data-page",
      "1",
    );
    expect(view.getByRole("textbox")).toBe(input);
    expect(onboarding.onAdvance).toHaveBeenCalledTimes(1);
  });

  it.each(["following", "reading", "wallet"] as const)(
    "handles growth below the viewport after a question appears (%s)",
    async (mode) => {
      // Keep React and Motion on jsdom's real animation clock throughout.
      // The suite's afterEach restores these browser globals.
      vi.stubGlobal("scrollTo", () => {});
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
      const frame = () =>
        act(
          () =>
            new Promise<void>((done) => requestAnimationFrame(() => done())),
        );
      // Model only measured growth of the transcript, with no browser layout.
      const resizes = new Map<() => void, Set<Element>>();
      vi.stubGlobal(
        "ResizeObserver",
        class {
          readonly nodes = new Set<Element>();
          constructor(private callback: () => void) {
            resizes.set(callback, this.nodes);
          }
          observe(node: Element) {
            this.nodes.add(node);
          }
          unobserve(node: Element) {
            this.nodes.delete(node);
          }
          disconnect() {
            resizes.delete(this.callback);
          }
        },
      );
      const question = {
        type: "action",
        id: "question",
        revision: 0,
        state: "pending",
        turn_id: "turn-1",
        request: {
          type: "user_input",
          call_id: "name",
          kind: "form",
          title: "Which item?",
          fields: [
            { name: "item", label: "Item", field_type: "text", required: true },
          ],
        },
      } as AomiRuntimeApi["pendingActions"][number];
      const wallet = {
        ...question,
        id: "review",
        request: { type: "sign" },
      } as AomiRuntimeApi["pendingActions"][number];
      const respondToAction = vi.fn();
      const model = api({
        isSubmitting: false,
        isRunning: true,
        turnState: "awaiting_action",
        pendingActions: mode === "wallet" ? [question, wallet] : [question],
        actionAttempts: new Map(),
        respondToAction,
      });
      const display = (text: string) => (
        <Fixture
          api={model}
          messages={[{ id: "turn:turn-1", role: "assistant", content: text }]}
        />
      );
      const view = render(display("Checking the name"));
      try {
        const viewport = view.getByTestId(testIds.messageList);
        let height = 1_000;
        Object.defineProperties(viewport, {
          scrollTop: { value: 700, writable: true },
          scrollHeight: { get: () => height },
          clientHeight: { value: 300 },
        });
        await frame();
        await frame();
        if (mode === "reading") {
          fireEvent.wheel(viewport, { deltaY: -120 });
          viewport.scrollTop = 580;
          fireEvent.scroll(viewport);
        }
        const start = viewport.scrollTop;
        const draft = view.getByLabelText("Reply");
        fireEvent.change(draft, { target: { value: "draft" } });
        const text = "The name alone is ambiguous.";
        view.rerender(display(text));
        const note = view.getByText(text);
        // Only this fixture's light text stub needs the production note class.
        note.classList.add("aui-working-note");
        // Same assistant message grew. Its new note begins 40px below the fold.
        height = 1_500;
        const top = () => 1_040 - viewport.scrollTop;
        note.getBoundingClientRect = () => ({ top: top() }) as DOMRect;
        expect(top()).toBeGreaterThan(viewport.clientHeight);
        // Wake only observers tracking the viewport and its child rows.
        const observers = [...resizes].filter(
          ([, nodes]) => nodes.has(viewport) && nodes.size > 1,
        );
        expect(observers.length).toBeGreaterThan(0);
        act(() => {
          for (const [wake] of observers) wake();
        });
        await frame();
        await frame();
        if (mode === "following") {
          expect(top()).toBeGreaterThanOrEqual(0);
          expect(top()).toBeLessThan(viewport.clientHeight);
        } else expect(viewport.scrollTop).toBe(start);
        expect(view.getByLabelText("Reply")).toHaveValue("draft");
        expect(respondToAction).not.toHaveBeenCalled();
      } finally {
        view.unmount();
        await frame();
      }
    },
  );

  it("turns Stop into Send while a typed answer is written", () => {
    const cancelGeneration = vi.fn();
    const respondToAction = vi.fn();
    const view = render(
      <Fixture
        api={api({
          isRunning: true,
          isSubmitting: false,
          turnState: "awaiting_action",
          cancelGeneration,
          respondToAction,
          actionAttempts: new Map(),
          pendingActions: [
            {
              type: "action",
              id: "question",
              state: "pending",
              revision: 0,
              turn_id: "turn-1",
              request: {
                type: "user_input",
                kind: "form",
                title: "Swap",
                call_id: "amount",
                fields: [
                  {
                    name: "size",
                    label: "Size",
                    field_type: "text",
                    required: true,
                  },
                ],
              },
            } as AomiRuntimeApi["pendingActions"][number],
          ],
        })}
      />,
    );
    const stop = () => view.getByRole("button", { name: "Stop generating" });
    expect(stop()).toBeEnabled();
    const write = (value: string) =>
      fireEvent.change(view.getByLabelText("Reply"), { target: { value } });
    write("Wait");
    expect(view.getByRole("button", { name: "Submit answer" })).toBeEnabled();
    expect(view.queryByRole("button", { name: "Stop generating" })).toBeNull();
    write("");
    expect(view.queryByRole("button", { name: "Submit answer" })).toBeNull();
    fireEvent.click(stop());
    expect(cancelGeneration).toHaveBeenCalledTimes(1);
    expect(respondToAction).not.toHaveBeenCalled();
  });

  it("keeps catalog/provider work stable on unrelated event/status snapshots while native messages still update", async () => {
    const view = render(<Fixture api={api()} />);
    await waitFor(() => expect(view.getByText("Saved answer")).toBeVisible());
    // Reader restoration legitimately updates ThreadBody on its first frame.
    // Measure unrelated runtime updates only after that initialization settles.
    await act(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    const before = work.catalog.mock.calls.length;
    const rowsBefore = work.row.mock.calls.length;
    view.rerender(
      <Fixture
        api={api({
          turnState: "processing",
          events: [
            {
              type: "turn_state_changed",
              state: "processing",
            } as AomiRuntimeApi["events"][number],
          ],
        })}
      />,
    );
    expect(view.getByTestId("live-activity")).toHaveTextContent("processing/1");
    expect(work.catalog.mock.calls.length).toBe(before);
    expect(work.row.mock.calls.length).toBe(rowsBefore);
    const changed: ThreadMessageLike[] = [
      {
        ...history[0],
        content: [{ type: "text", text: "Updated terminal answer" }],
        status: { type: "complete", reason: "stop" },
      },
    ];
    view.rerender(<Fixture api={api()} messages={changed} />);
    await waitFor(() =>
      expect(view.getByText("Updated terminal answer")).toBeVisible(),
    );
    expect(view.queryByText("Saved answer")).toBeNull();
    expect(work.catalog.mock.calls.length).toBe(before);
  });
  it("publishes task presence, native terminal text, and notices while skipping unchanged message rows", async () => {
    const empty = pendingResponse();
    const view = render(<Fixture api={api()} messages={empty} />);
    await act(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    expect(
      view.getByRole("status", { name: "Waiting for response" }),
    ).toBeVisible();
    const started = {
      agent: "aomi/market",
      type: "task_started",
      agent_id: "child",
      call_id: "child-call",
      occurred_at: 1,
    } as AomiRuntimeApi["events"][number];
    view.rerender(
      <Fixture api={api({ events: [started] })} messages={empty} />,
    );
    expect(
      view.queryByRole("status", { name: "Waiting for response" }),
    ).toBeNull();
    const running = work.row.mock.calls.length;
    const phase = {
      ...started,
      type: "task_phase",
      phase: "Reading prices",
      elapsed_ms: 10,
    } as AomiRuntimeApi["events"][number];
    view.rerender(
      <Fixture api={api({ events: [started, phase] })} messages={empty} />,
    );
    expect(work.row.mock.calls.length).toBe(running);
    const completed = {
      ...started,
      type: "task_completed",
      status: "completed",
    } as AomiRuntimeApi["events"][number];
    view.rerender(
      <Fixture api={api({ events: [started, completed] })} messages={empty} />,
    );
    expect(
      view.getByRole("status", { name: "Waiting for response" }),
    ).toBeVisible();
    expect(work.row.mock.calls.length).toBeGreaterThan(running);
    view.rerender(
      <Fixture
        api={api()}
        messages={[
          { ...empty[0], status: { type: "complete", reason: "stop" } },
        ]}
      />,
    );
    expect(
      view.queryByRole("status", { name: "Waiting for response" }),
    ).toBeNull();
    expect(view.getByTestId(testIds.assistantMessage)).toHaveClass("py-0");
    const terminal: ThreadMessageLike[] = [
      {
        ...empty[0],
        content: [{ type: "text", text: "The terminal answer" }],
        status: { type: "complete", reason: "stop" },
      },
    ];
    view.rerender(<Fixture api={api()} messages={terminal} />);
    expect(view.getByText("The terminal answer")).toBeVisible();
    expect(
      view.queryByRole("status", { name: "Waiting for response" }),
    ).toBeNull();
    view.rerender(
      <Fixture
        api={api()}
        messages={[
          {
            ...terminal[0],
            metadata: {
              custom: {
                aomiNoticeKind: "error",
                aomiNoticeTitle: "Admission failed",
              },
            },
          },
        ]}
      />,
    );
    expect(view.getByText("Admission failed")).toBeVisible();
  });
  it("hands the dot to the working trace once the send is accepted", () => {
    const empty = pendingResponse();
    const view = render(<Fixture api={api()} messages={empty} />);
    expect(
      view.getByRole("status", { name: "Waiting for response" }),
    ).toBeVisible();
    view.rerender(
      <Fixture
        api={api({ isSubmitting: false, turnState: "processing" })}
        messages={empty}
      />,
    );
    expect(
      view.queryByRole("status", { name: "Waiting for response" }),
    ).toBeNull();
    view.rerender(
      <Fixture
        api={api({ isSubmitting: false, isStartUncertain: true })}
        messages={empty}
      />,
    );
    expect(
      view.getByRole("status", { name: "Waiting for response" }),
    ).toBeVisible();
  });
  it.each([
    [
      "execution_interrupted",
      "Work interrupted",
      "Check the last completed step before continuing.",
    ],
    [
      "execution_active_timeout",
      "Paused at the work time limit",
      "Finished steps are saved.",
    ],
  ])("offers Continue for %s", (code, title, detail) => {
    const view = render(
      <Fixture
        api={api({ isSubmitting: false })}
        messages={[
          {
            id: "aomi-notice-1",
            role: "assistant",
            content: [{ type: "text", text: code }],
            metadata: {
              custom: {
                aomiNoticeKind: "error",
                aomiNoticeTitle: "Error",
                aomiNoticeCode: code,
              },
            },
          },
        ]}
      />,
    );
    expect(view.getByText(title)).toBeVisible();
    expect(view.getByText(detail)).toBeVisible();
    expect(view.queryByText(code)).toBeNull();
    expect(view.getByTestId(testIds.notice)).not.toHaveClass(
      "border-destructive/40",
    );
    expect(view.getByTestId(testIds.continueAfterPause)).toBeEnabled();
  });
  it("keeps the receipt guidance when a follow-up expires", () => {
    const detail =
      "The follow-up timed out. Some steps may still be unfinished. Check the receipt before asking me to continue.";
    const view = render(
      <Fixture
        api={api({ isSubmitting: false })}
        messages={[
          {
            id: "aomi-notice-1",
            role: "assistant",
            content: [{ type: "text", text: detail }],
            metadata: {
              custom: {
                aomiNoticeKind: "error",
                aomiNoticeTitle: "Error",
                aomiNoticeCode: "execution_deadline_expired",
              },
            },
          },
        ]}
      />,
    );
    expect(view.getByText("Time limit reached")).toBeVisible();
    expect(view.getByText(detail)).toBeVisible();
    expect(view.queryByTestId(testIds.continueAfterPause)).toBeNull();
  });
  it.each([
    ["execution_budget_exhausted", /spending limit/],
    ["execution_credits_held", /reserved/],
    ["execution_credits_insufficient", /Add funds/],
  ] as const)(
    "shows %s inline without a second assistant row",
    (code, text) => {
      const view = render(
        <Fixture
          api={api({ isSubmitting: false })}
          messages={[
            {
              id: "notice",
              role: "assistant",
              content: [{ type: "text", text: code }],
              metadata: {
                custom: { aomiNoticeKind: "error", aomiNoticeCode: code },
              },
            },
          ]}
        />,
      );
      expect(view.getByTestId(testIds.notice)).toHaveTextContent(text);
      expect(view.queryByTestId(testIds.continueAfterPause)).toBeNull();
      expect(view.queryByTestId(testIds.assistantMessage)).toBeNull();
      if (code !== "execution_credits_insufficient")
        expect(view.queryByText("Add funds")).toBeNull();
    },
  );
  it("offers a guest sign-in when the free allowance stops a turn", async () => {
    const { page, rerender, findByTestId } = guestThread([]);
    const code = "execution_budget_exhausted";
    rerender(
      page([
        { id: "ask", role: "user", content: "Has DOGE fallen too far?" },
        {
          id: "notice",
          role: "assistant",
          content: code,
          metadata: {
            custom: { aomiNoticeKind: "error", aomiNoticeCode: code },
          },
        },
      ]),
    );
    expect(await findByTestId(testIds.notice)).toHaveTextContent("Sign in");
  });
  it("shows a failed saved chat as an error with Retry, not the welcome", () => {
    const retryThreadLoad = vi.fn();
    const view = render(
      <Fixture
        api={api({ threadLoadError: true, retryThreadLoad })}
        messages={[]}
      />,
    );
    expect(view.getByText("Couldn't load this chat")).toBeVisible();
    expect(view.queryByTestId(testIds.composer)).toBeNull();
    fireEvent.click(view.getByTestId(testIds.threadLoadRetry));
    expect(retryThreadLoad).toHaveBeenCalledOnce();
  });
  it("updates a native message when it is no longer the last message", async () => {
    const empty = pendingResponse();
    const view = render(<Fixture api={api()} messages={empty} />);
    expect(
      view.getByRole("status", { name: "Waiting for response" }),
    ).toBeVisible();
    view.rerender(
      <Fixture
        api={api()}
        messages={[
          ...empty,
          {
            id: "next-prompt",
            role: "user",
            content: [{ type: "text", text: "Next prompt" }],
          },
          { ...empty[0], id: "next-live" },
        ]}
      />,
    );
    await waitFor(() =>
      expect(view.getAllByTestId(testIds.assistantMessage)).toHaveLength(2),
    );
    const rows = view.getAllByTestId(testIds.assistantMessage);
    expect(
      within(rows[0]).queryByRole("status", { name: "Waiting for response" }),
    ).toBeNull();
    expect(
      within(rows[1]).getByRole("status", { name: "Waiting for response" }),
    ).toBeVisible();
  });
  it("updates pending-review state and native loading, without delaying controls", async () => {
    const view = render(<Fixture api={api()} />);
    await waitFor(() => expect(view.getByText("Saved answer")).toBeVisible());
    const before = work.catalog.mock.calls.length;
    view.rerender(
      <Fixture
        api={api({
          pendingActions: [{} as AomiRuntimeApi["pendingActions"][number]],
        })}
      />,
    );
    expect(work.catalog.mock.calls.length).toBeGreaterThan(before);
    const reviewing = work.catalog.mock.calls.length;
    view.rerender(<Fixture api={api()} />);
    const noReview = work.catalog.mock.calls.length;
    view.rerender(<Fixture api={api()} loading />);
    await waitFor(() =>
      expect(work.catalog.mock.calls.length).toBeGreaterThan(noReview),
    );
    expect(work.catalog.mock.calls.length).toBeGreaterThan(reviewing);
    view.rerender(<Fixture api={api()} />);
    await waitFor(() =>
      expect(view.getByRole("button", { name: "Send message" })).toBeEnabled(),
    );
    const ready = work.catalog.mock.calls.length;
    view.rerender(<Fixture api={api()} sendDisabled />);
    expect(view.getByRole("button", { name: "Send message" })).toBeDisabled();
    expect(work.catalog.mock.calls.length).toBeGreaterThan(ready);
    view.rerender(<Fixture api={api()} sendDisabled={false} />);
    await act(async () => {});
    expect(view.getByText("Saved answer")).toBeVisible();
    expect(view.getByRole("button", { name: "Send message" })).toBeEnabled();
  });
  it("adds activity when a runtime arrives and removes it when the runtime leaves", async () => {
    const view = render(<Fixture api={null} />);
    await waitFor(() => expect(view.getByText("Saved answer")).toBeVisible());
    expect(view.queryByTestId("live-activity")).toBeNull();
    const before = work.catalog.mock.calls.length;
    view.rerender(<Fixture api={api()} />);
    expect(view.getByTestId("live-activity")).toBeVisible();
    expect(work.catalog.mock.calls.length).toBeGreaterThan(before);
    view.rerender(<Fixture api={null} />);
    expect(view.queryByTestId("live-activity")).toBeNull();
  });
});
