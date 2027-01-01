import { useMemo, type ReactNode } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  AssistantRuntimeProvider,
  ComposerPrimitive,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { AomiRuntimeApiProvider, type AomiRuntimeApi } from "@aomi-labs/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { AomiFrame } from "@/frame/aomi-frame";
import { OnboardingContext, type Onboarding } from "@/frame/onboarding";
import { testIds } from "@/test-ids";
import { GuestRights } from "./guest-questions";
import type { QuestionReply } from "./question/question-dock";

vi.mock("@/thread/assistant-turn-parts", () => ({
  AssistantTurnParts: () => null,
}));
vi.mock("@/thread/capability-message-text", () => ({
  CapabilityMessageText: () => null,
}));
vi.mock("@/thread/trace-attribution", () => ({
  TraceAttributionProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/controls/payment-required-gate", () => ({
  PaymentRequiredGate: () => null,
  CreditNotice: () => null,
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
// The real editor is a contenteditable. An input keeps the same contract.
vi.mock("@/composer/capability-composer/input", () => ({
  CapabilityMentionInput: ({
    reply,
    placeholder,
  }: {
    placeholder?: string;
    reply?: QuestionReply;
  }) =>
    reply ? (
      <input
        role="textbox"
        aria-label="Message input"
        placeholder={placeholder}
        value={reply.value}
        onChange={(event) => reply.setText(event.target.value)}
      />
    ) : (
      <ComposerPrimitive.Input
        role="textbox"
        aria-label="Message input"
        placeholder={placeholder}
      />
    ),
}));

const identity = (message: ThreadMessageLike) => message;
const onNew = vi.fn(async (_message: unknown) => {});
const cancelGeneration = vi.fn();
const respondToAction = vi.fn(async () => undefined);
const rejectAction = vi.fn(async () => undefined);
const stories = Array.from({ length: 6 }, (_, i) => ({
  label: `Story ${i}`,
  prompt: `Question ${i}?`,
}));
const said = (text: string): ThreadMessageLike[] => [
  { id: "asked", role: "user", content: text },
  { id: "answer", role: "assistant", content: "An answer" },
];
const pending = (field: object = {}) =>
  ({
    type: "action",
    id: "question",
    state: "pending",
    revision: 3,
    turn_id: "turn-1",
    request: {
      type: "user_input",
      kind: "form",
      title: "Asset",
      call_id: "asset",
      fields: [
        {
          name: "asset",
          label: "Which asset?",
          field_type: "text",
          required: true,
          ...field,
        },
      ],
    },
  }) as unknown as AomiRuntimeApi["pendingActions"][number];

const idle = {
  events: [],
  pendingActions: [],
  isStopping: false,
  isSubmitting: false,
  isRunning: false,
  turnState: "complete",
  getThreadMetadata: () => undefined,
  commits: [],
  notifications: [],
} as unknown as Partial<AomiRuntimeApi>;
const researching = { isRunning: true, turnState: "processing" } as const;
const asking = {
  isRunning: true,
  turnState: "awaiting_action",
  pendingActions: [pending()],
} as Partial<AomiRuntimeApi>;

type Scene = {
  runtime?: Partial<AomiRuntimeApi>;
  messages?: ThreadMessageLike[];
  onboarding?: Partial<Onboarding> | null;
};
function Fixture({ runtime, messages = [], onboarding }: Scene) {
  const api = {
    ...idle,
    actionAttempts: new Map(),
    cancelGeneration,
    respondToAction,
    rejectAction,
    ...runtime,
  } as unknown as AomiRuntimeApi;
  const native = useExternalStoreRuntime({
    messages,
    isRunning: api.isRunning,
    onNew,
    convertMessage: identity,
    queue: {
      items: [],
      enqueue: (message) => void onNew(message),
      steer: () => {},
      remove: () => {},
      clear: () => {},
    },
  });
  const composer = useMemo(() => <AomiFrame.Composer />, []);
  const guest =
    onboarding === null
      ? undefined
      : ({
          suggestions: stories,
          refresh: vi.fn(),
          onAdvance: vi.fn(),
          onInvite: vi.fn(),
          ...onboarding,
        } as Onboarding);
  return (
    <OnboardingContext.Provider value={guest}>
      <AomiRuntimeApiProvider value={api}>
        <AssistantRuntimeProvider runtime={native}>
          {composer}
        </AssistantRuntimeProvider>
      </AomiRuntimeApiProvider>
    </OnboardingContext.Provider>
  );
}
function open(scene: Scene = {}) {
  const view = render(<Fixture {...scene} />);
  return {
    ...view,
    show: async (next: Scene) => {
      view.rerender(<Fixture {...next} />);
      await settle();
    },
    /** The same page, with the turn in another state. */
    turn: async (runtime?: Scene["runtime"]) => {
      view.rerender(<Fixture {...scene} runtime={runtime} />);
      await settle();
    },
  };
}

// The native composer publishes text and sends after a tick.
const settle = () =>
  act(async () => {
    await new Promise((done) => setTimeout(done));
  });
const input = () => screen.getByRole<HTMLInputElement>("textbox");
const write = (value: string) =>
  fireEvent.change(input(), { target: { value } });
const list = () => screen.queryByRole("group", { name: "Other questions" });
const listed = () =>
  within(list()!)
    .queryAllByRole("button")
    .map((button) => button.textContent);
const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const choose = async (question: string) => {
  fireEvent.click(input());
  fireEvent.click(within(list()!).getByRole("button", { name: question }));
  await settle();
};
const enter = () => fireEvent.submit(screen.getByTestId(testIds.composer));
const submit = async () => {
  enter();
  await settle();
};
const arrow = () => screen.getByTestId(testIds.send);
const sentTexts = () =>
  onNew.mock.calls.map(
    ([message]) =>
      (message as { content: { text: string }[] }).content[0]!.text,
  );
const isNew = () => screen.queryByText("New question");

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  for (const mock of [onNew, cancelGeneration, respondToAction, rejectAction])
    mock.mockClear();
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
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});

describe("a pending question", () => {
  it("still gets typed text as its answer, once", async () => {
    open({ runtime: asking, messages: said("First?") });
    write("ETH");
    enter();
    await submit();
    expect(respondToAction).toHaveBeenCalledTimes(1);
    expect(respondToAction).toHaveBeenCalledWith("question", {
      status: "user_input",
      value: { asset: "ETH" },
    });
    expect(onNew).not.toHaveBeenCalled();
    expect(cancelGeneration).not.toHaveBeenCalled();
  });

  it.each([
    ["typed answers", {}],
    [
      "choices",
      {
        field_type: "select",
        options: [
          { id: "eth", label: "ETH" },
          { id: "btc", label: "BTC" },
        ],
      },
    ],
  ])(
    "never receives a picked question (%s), which waits for the turn to end",
    async (_, field) => {
      const runtime = { ...asking, pendingActions: [pending(field)] };
      const messages = said("First?");
      const view = open({ runtime, messages });
      await choose("Question 0?");
      expect(isNew()).toBeVisible();
      enter();
      enter();
      fireEvent.click(
        screen.getByTestId(testIds.composer).querySelector("[type=submit]")!,
      );
      await settle();
      expect(cancelGeneration).toHaveBeenCalledTimes(1);
      expect(onNew).not.toHaveBeenCalled();
      await view.turn({ ...runtime, isStopping: true });
      expect(onNew).not.toHaveBeenCalled();
      await view.turn({ turnState: "interrupted" });
      expect(sentTexts()).toEqual(["Question 0?"]);
      expect(respondToAction).not.toHaveBeenCalled();
      expect(rejectAction).not.toHaveBeenCalled();
      expect(isNew()).toBeNull();
    },
  );

  it("keeps an answer in progress, and takes it again after the pick is dropped", async () => {
    open({ runtime: asking, messages: said("First?") });
    write("My half answer");
    await choose("Question 0?");
    expect(input()).toHaveValue("Question 0?");
    click("Drop this question");
    await settle();
    expect(input()).toHaveValue("My half answer");
    await submit();
    await waitFor(() =>
      expect(respondToAction).toHaveBeenCalledWith("question", {
        status: "user_input",
        value: { asset: "My half answer" },
      }),
    );
    expect(onNew).not.toHaveBeenCalled();
  });

  it("keeps its hint, the only guest placeholder", async () => {
    const view = open({ runtime: asking, messages: said("First?") });
    expect(input()).toHaveAttribute("placeholder", "Write your answer…");
    await view.show({ messages: said("First?") });
    expect(input().placeholder).toBe("");
    expect(input()).toHaveAccessibleName("Message input");
  });
});

describe("running research", () => {
  it("takes typed text as a follow-up, as before", async () => {
    open({ runtime: researching, messages: said("First?") });
    write("Also check SOL");
    await submit();
    expect(sentTexts()).toEqual(["Also check SOL"]);
    expect(cancelGeneration).not.toHaveBeenCalled();
  });

  it("never receives a picked question, edited or not", async () => {
    const messages = said("First?");
    const view = open({ runtime: researching, messages });
    await choose("Question 0?");
    write("Question 0, but for SOL?");
    expect(isNew()).toBeVisible();
    await submit();
    expect(cancelGeneration).toHaveBeenCalledTimes(1);
    expect(onNew).not.toHaveBeenCalled();
    await view.turn({ ...researching, isStopping: true });
    await view.turn({ turnState: "interrupted" });
    expect(sentTexts()).toEqual(["Question 0, but for SOL?"]);
  });

  it("sends nothing when Stop fails, and can try again", async () => {
    const messages = said("First?");
    const view = open({ runtime: researching, messages });
    await choose("Question 0?");
    await submit();
    await view.turn({ ...researching, isStopping: true });
    await view.turn(researching);
    expect(onNew).not.toHaveBeenCalled();
    expect(input()).toHaveValue("Question 0?");
    expect(isNew()).toBeVisible();
    await submit();
    expect(cancelGeneration).toHaveBeenCalledTimes(2);
  });

  it("does not send a question dropped while the old turn stops", async () => {
    const messages = said("First?");
    const view = open({ runtime: researching, messages });
    await choose("Question 0?");
    await submit();
    await view.turn({ ...researching, isStopping: true });
    click("Drop this question");
    await settle();
    await view.turn({ turnState: "interrupted" });
    expect(onNew).not.toHaveBeenCalled();
  });

  it("keeps Stop while the input is empty", async () => {
    open({ runtime: researching, messages: said("First?") });
    fireEvent.click(input());
    expect(list()).toHaveAttribute("data-in-flow");
    click("Stop generating");
    await settle();
    expect(cancelGeneration).toHaveBeenCalledTimes(1);
  });
});

describe("sending", () => {
  it("never sends an empty or blank message", async () => {
    open();
    expect(arrow()).toBeDisabled();
    await submit();
    write("   ");
    await submit();
    expect(onNew).not.toHaveBeenCalled();
  });

  it("does not submit a choice from an empty input", async () => {
    open({
      runtime: {
        ...asking,
        isRunning: false,
        pendingActions: [
          pending({
            field_type: "select",
            options: [
              { id: "eth", label: "ETH" },
              { id: "btc", label: "BTC" },
            ],
            default: "eth",
          }),
        ],
      },
      messages: said("First?"),
    });
    expect(arrow()).toBeDisabled();
    await submit();
    expect(respondToAction).not.toHaveBeenCalled();
  });

  it("sends once for Enter and a double click", async () => {
    open();
    write("What is ETH doing?");
    enter();
    fireEvent.click(arrow());
    await submit();
    expect(sentTexts()).toEqual(["What is ETH doing?"]);
  });

  it("holds the next message while one is being accepted", async () => {
    const messages = said("First?");
    const view = open({
      runtime: { ...researching, isSubmitting: true },
      messages,
    });
    write("Second?");
    await submit();
    expect(onNew).not.toHaveBeenCalled();
    await view.turn();
    expect(input()).toHaveValue("Second?");
    await submit();
    expect(sentTexts()).toEqual(["Second?"]);
  });

  it("starts a picked question's own turn from a result, without stopping", async () => {
    open({ messages: said("First?") });
    await choose("Question 0?");
    expect(isNew()).toBeVisible();
    expect(onNew).not.toHaveBeenCalled();
    await submit();
    expect(sentTexts()).toEqual(["Question 0?"]);
    expect(cancelGeneration).not.toHaveBeenCalled();
  });
});

describe("the list", () => {
  it("fills the input and gives the person's words back", async () => {
    open();
    write("My own words");
    await choose("Question 1?");
    expect(list()).toBeNull();
    await choose("Question 2?");
    expect(input()).toHaveValue("Question 2?");
    click("Bring back my words");
    await settle();
    expect(input()).toHaveValue("My own words");
    expect(isNew()).toBeNull();
    expect(onNew).not.toHaveBeenCalled();
  });

  it("moves focus to the input after a choice, without opening again", async () => {
    open({ messages: said("First?") });
    await choose("Question 0?");
    await waitFor(() => expect(input()).toHaveFocus());
    expect(list()).toBeNull();
  });

  it("leaves out the story on the page and questions already asked", async () => {
    const view = open();
    fireEvent.click(input());
    expect(listed()).toEqual([
      "Question 1?",
      "Question 2?",
      "Question 3?",
      "Question 4?",
      "More questions",
    ]);
    await view.show({ messages: said("Question 1?\n\nStory: “Story 1”") });
    expect(listed()).not.toContain("Question 1?");
    expect(listed()).toContain("Question 0?");
  });

  it("adds real questions until none are left, and moves focus to them", async () => {
    const refresh = vi.fn();
    open({ onboarding: { refresh } });
    fireEvent.click(input());
    const more = screen.getByRole("button", { name: "More questions" });
    act(() => more.focus());
    fireEvent.click(more);
    expect(screen.getByRole("button", { name: "Question 5?" })).toHaveFocus();
    act(() => more.focus());
    fireEvent.click(more);
    expect(
      screen.getByRole("button", { name: "Get a spot quote" }),
    ).toHaveFocus();
    expect(listed()).toEqual([
      ...stories.slice(1).map((story) => story.prompt),
      "Can I try a small perp?",
      "Check a prediction market",
      "Compare lending rates",
      "Get a spot quote",
    ]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("takes a new batch while open, and keeps the typed words", async () => {
    const view = open();
    write("My own words");
    fireEvent.click(input());
    act(() => screen.getByRole("button", { name: "Question 1?" }).focus());
    await view.show({ onboarding: { suggestions: [], loading: true } });
    expect(list()).toHaveTextContent("Reading today’s markets.");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(input()).toHaveFocus();
    const fresh = [6, 7].map((i) => ({
      label: `Story ${i}`,
      prompt: `Question ${i}?`,
    }));
    await view.show({ onboarding: { suggestions: fresh } });
    expect(listed()[0]).toBe("Question 7?");
    expect(
      screen.getByRole("button", { name: "Story 6. Question 6?" }),
    ).toBeVisible();
    expect(input()).toHaveValue("My own words");
    expect(onNew).not.toHaveBeenCalled();
  });

  it("keeps the card in front when a line under a question changes", async () => {
    const view = open();
    const top = { name: "Story 1. Question 1?" };
    fireEvent.keyDown(
      screen.getByRole("button", { name: "Story 0. Question 0?" }),
      { key: "ArrowRight" },
    );
    expect(screen.getByRole("button", top)).toBeVisible();
    const live = stories.map((story) => ({ ...story, topic: "$1B in bets" }));
    await view.show({ onboarding: { suggestions: live } });
    // The dial takes no change until it has rested.
    await waitFor(
      () => expect(screen.getAllByText("$1B in bets")[0]).toBeVisible(),
      { timeout: 2500 },
    );
    expect(screen.getByRole("button", top)).toBeVisible();
  });

  it("offers Try again as its last row only when loading failed", async () => {
    const refresh = vi.fn();
    open({ onboarding: { suggestions: [], refresh } });
    fireEvent.click(input());
    expect(list()).toHaveTextContent("Today’s stories didn’t load.");
    expect(listed().at(-1)).toBe("Try again");
    fireEvent.click(within(list()!).getByRole("button", { name: "Try again" }));
    expect(refresh).toHaveBeenCalledOnce();
    expect(list()).toBeVisible();
  });

  it("says when stories take long, without calling it a failure", async () => {
    const loading = { suggestions: [], loading: true };
    const view = open({ onboarding: loading });
    fireEvent.click(input());
    expect(list()).toHaveTextContent("Reading today’s markets.");
    await view.show({ onboarding: { ...loading, slow: true } });
    expect(
      screen.getAllByText("Today’s stories are taking a while."),
    ).toHaveLength(2);
    expect(screen.queryByText("Try again")).toBeNull();
    expect(listed()).toContain("Compare lending rates");
    await view.show({});
    expect(screen.queryByText(/Today’s stories/)).toBeNull();
  });

  it("opens for a click or Tab, not for focus the page moves", async () => {
    open();
    act(() => input().focus());
    expect(list()).toBeNull();
    act(() => input().blur());
    fireEvent.keyDown(document.body, { key: "Tab" });
    act(() => input().focus());
    fireEvent.keyUp(input(), { key: "Tab" });
    expect(list()).toBeVisible();
    fireEvent.keyDown(input(), { key: "Escape" });
    expect(list()).toBeNull();
  });

  it("closes on focus elsewhere and on sending", async () => {
    open();
    act(() => input().focus());
    fireEvent.click(input());
    act(() => screen.getByRole("button", { name: "Sign in" }).focus());
    expect(list()).toBeNull();
    fireEvent.click(input());
    write("Hello");
    await submit();
    expect(list()).toBeNull();
  });

  it("stays until a press elsewhere is over, so its target can't move", async () => {
    open({ runtime: researching, messages: said("First?") });
    act(() => input().focus());
    fireEvent.click(input());
    fireEvent.pointerDown(document.body);
    act(() => input().blur());
    expect(list()).toBeVisible();
    fireEvent.pointerUp(document.body);
    await waitFor(() => expect(list()).toBeNull());
  });

  it("is walked with the arrow keys from an empty input", async () => {
    open();
    act(() => input().focus());
    fireEvent.click(input());
    fireEvent.keyDown(input(), { key: "ArrowUp" });
    const more = screen.getByRole("button", { name: "More questions" });
    expect(more).toHaveFocus();
    fireEvent.keyDown(more, { key: "ArrowUp" });
    expect(screen.getByRole("button", { name: "Question 4?" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(input()).toHaveFocus();
    expect(list()).toBeNull();
  });
});

it("leaves the ordinary composer alone", async () => {
  open({ onboarding: null, messages: said("First?") });
  fireEvent.click(input());
  expect(list()).toBeNull();
  expect(input()).toHaveAttribute("placeholder", "Reply to Aomi…");
  expect(document.querySelector(".aui-guest-composer")).toBeNull();
});

it("marks the box while the list is open, so the page can make room", () => {
  open();
  const box = document.querySelector(".aui-guest-composer");
  expect(box).not.toHaveAttribute("data-open");
  fireEvent.click(input());
  expect(box).toHaveAttribute("data-open");
  fireEvent.keyDown(input(), { key: "Escape" });
  expect(box).not.toHaveAttribute("data-open");
});

describe("the line under the box", () => {
  afterEach(() => vi.useRealTimers());

  it("takes its year from today", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2027, 5, 1) });
    open();
    expect(
      screen.getByText("© 2027 Aomi Labs. All rights reserved."),
    ).toBeVisible();
  });

  it("is left out by the server, whose year may differ", () => {
    expect(renderToString(<GuestRights />)).not.toContain("Aomi Labs");
  });
});
