import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  AssistantRuntimeProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
} from "@assistant-ui/react";
import { projectAssistantMessages } from "@aomi-labs/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ReplySendBlocked } from "./reply-prompts";
import { AssistantTurnParts } from "./assistant-turn-parts";
import {
  ExploreIdeas,
  OnboardingContext,
  CONTINUE_REQUEST,
} from "@/frame/onboarding";

vi.mock("@/frame/runtime-account", () => ({
  useRuntimeAccount: () => state.account,
}));
const openPicker = vi.hoisted(() => vi.fn());
const takeLogin = vi.hoisted(() => vi.fn(() => false));
vi.mock("@/wallet/picker/wallet-picker-context", () => ({
  useWalletPicker: () => ({ openPicker, takeLogin }),
}));
const state = vi.hoisted(() => ({
  account: { kind: "user", id: "u" },
  pendingActions: [] as unknown[],
  events: [] as unknown[],
  sendDisabled: false,
  currentThreadId: "chat",
  isRemoteThread: () => true,
}));
vi.mock("@aomi-labs/react", async (original) => ({
  ...(await original<typeof import("@aomi-labs/react")>()),
  useOptionalAomiRuntime: () => ({
    ...state,
    turnState: "complete",
  }),
  useThreadTaskRuns: () => ({}),
}));

const onNew = vi.fn(async () => {});
function Answer() {
  return (
    <MessagePrimitive.Root>
      <AssistantTurnParts />
    </MessagePrimitive.Root>
  );
}
const text =
  "Two pools found.\n\n{{prompt:Compare yields}}\n{{prompt:Review approval|Review USDC allowance for Permit2 on Base}}";
function Fixture({
  source = text,
  onboarding,
  running = false,
  stale = false,
}: {
  source?: string;
  onboarding?: import("@aomi-labs/client").MessageEvent["onboarding"];
  running?: boolean;
  stale?: boolean;
}) {
  const meta = (sequence: number) => ({
    event_id: "event-" + sequence,
    occurred_at: 1_735_000_000_000 + sequence,
    sequence,
    turn_id: "t",
  });
  const messages = projectAssistantMessages([
    {
      ...meta(1),
      type: "message",
      sender: "user",
      message_key: "question",
      content: "My pools",
    },
    {
      ...meta(2),
      type: "message",
      sender: "agent",
      message_key: "answer",
      content: source,
      onboarding,
    },
    {
      ...meta(3),
      type: "turn_state_changed",
      state: running ? "processing" : "complete",
    },
  ]);
  if (stale)
    messages.push({ id: "next", role: "user", content: "Something else" });
  const runtime = useExternalStoreRuntime({
    messages,
    isRunning: running,
    onNew,
    convertMessage: (message) => message,
  });
  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadPrimitive.Root>
        <ReplySendBlocked.Provider value={state.sendDisabled}>
          <ThreadPrimitive.Messages
            components={{ UserMessage: () => null, AssistantMessage: Answer }}
          />
        </ReplySendBlocked.Provider>
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  onNew.mockClear();
  takeLogin.mockReset();
  state.account = { kind: "user", id: "u" };
  state.pendingActions = [];
  state.events = [];
  state.sendDisabled = false;
});

it.each(["Compare yields", "Review USDC allowance for Permit2 on Base"])(
  "sends the visible prompt once as normal user text (%s)",
  async (prompt) => {
    render(<Fixture />);
    const target = await screen.findByText(prompt);
    expect(screen.getByText("Review approval")).toBeVisible();
    expect(screen.queryByText(/\{\{prompt:/)).toBeNull();
    expect(onNew).not.toHaveBeenCalled();
    fireEvent.click(target);
    await waitFor(() =>
      expect(onNew).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          role: "user",
          content: [{ type: "text", text: prompt }],
        }),
      ),
    );
    expect(
      screen.queryByRole("group", { name: "Suggested follow-ups" }),
    ).toBeNull();
  },
);

it("shows the full message only when it says more than its label", async () => {
  render(
    <Fixture
      source={
        "Done.\n\n{{prompt:Retry withdrawal|Retry the Aave USDC withdrawal on Arbitrum}}\n{{prompt:Preview Kamino|Preview lending 300 USDC in the Kamino vault}}"
      }
    />,
  );
  expect(
    await screen.findByRole("button", { name: "Retry withdrawal" }),
  ).toHaveAttribute("title", "Retry the Aave USDC withdrawal on Arbitrum");
  expect(
    screen.getByText("Preview lending 300 USDC in the Kamino vault"),
  ).toBeVisible();
});

it.each(["old", "busy", "review", "disabled"])(
  "suppresses suggestions while %s",
  async (mode) => {
    state.pendingActions =
      mode === "review" ? [{ request: { type: "user_input" } }] : [];
    state.sendDisabled = mode === "disabled";
    render(
      <Fixture
        source={text + "\n{{offer_sign_in}}"}
        stale={mode === "old"}
        running={mode === "busy"}
      />,
    );
    await screen.findByText("Two pools found.");
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    expect(screen.queryByText("Compare yields")).toBeNull();
    expect(screen.queryByText(/\{\{prompt:/)).toBeNull();
  },
);
it("never activates code, quoted examples, malformed or hidden prompts", async () => {
  render(
    <Fixture
      source={[
        "Answer",
        "~~~text\n{{prompt:Inside code}}\n~~~",
        "> {{prompt:Quoted}}",
        "[{{prompt:Link}}](https://example.com)",
        "{{prompt:Empty| }}",
        "{{prompt:Extra|One|Two}}",
        "{{prompt:Hidden|abc\u202edef}}",
        "{{prompt:Long|" + "a".repeat(161) + "}}",
      ].join("\n\n")}
    />,
  );
  await screen.findByText("Answer");
  expect(
    screen.queryByRole("group", { name: "Suggested follow-ups" }),
  ).toBeNull();
});
it("limits a reply to three distinct follow-ups", async () => {
  render(
    <Fixture
      source={
        "Answer\n\n{{prompt:One}}\n\n{{prompt:One}}\n{{prompt:Two}}\n{{prompt:Three}}\n{{prompt:Four}}"
      }
    />,
  );
  expect(await screen.findByText("One")).toBeVisible();
  expect(screen.getByText("Two")).toBeVisible();
  expect(screen.getByText("Three")).toBeVisible();
  expect(screen.queryByText("Four")).toBeNull();
});

const answered = (id: string, label: string, answer: unknown) => ({
  type: "action",
  id,
  turn_id: "t",
  revision: 2,
  state: "completed",
  request: {
    type: "user_input",
    kind: "form",
    call_id: id,
    title: "Your view",
    fields: [
      {
        name: "answer",
        label,
        field_type: "select",
        required: true,
        options: [
          { id: "drop", label: "More to fall" },
          { id: "help", label: "Help me decide" },
        ],
      },
    ],
  },
  result: { status: "user_input", value: { answer } },
});
const LURE = "Sell everything now";

it.each([
  ["the view", answered("view", "Dip or drop?", "drop")],
  ["which token was meant", answered("token", `${LURE}?`, "drop")],
])(
  "sends one fixed read-only request after an answer about %s",
  async (_, event) => {
    // The question and its options are all the agent's words.
    event.request.fields[0]!.options[0]!.label = LURE;
    state.events = [event];
    render(
      <Fixture
        source={`Ready.\n\n{{prompt:What can go wrong?}}\n{{offer_sign_in:${LURE}}}`}
      />,
    );
    await screen.findByText("Ready.");
    expect(screen.getByText("What can go wrong?")).toBeVisible();
    expect(screen.queryByText(/verified|confirmed/i)).toBeNull();
    // The whole message is on screen before it is sent.
    expect(screen.getByText(CONTINUE_REQUEST)).toBeVisible();
    expect(CONTINUE_REQUEST).toMatch(/Don’t prepare, stage, sign or submit/);
    expect(onNew).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() =>
      expect(onNew).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          content: [{ type: "text", text: CONTINUE_REQUEST }],
          runConfig: expect.objectContaining({
            custom: { aomiOnboardingContinue: true },
          }),
        }),
      ),
    );
  },
);

it("lets a guest continue after signing in without auto-sending", async () => {
  openPicker.mockClear();
  // A useful answer can invite sign-in without a prior question or amount.
  const guided = {
    suggestions: [],
    refresh: vi.fn(),
    onAdvance: vi.fn(),
    onInvite: vi.fn(),
  };
  const at = (guest: boolean) => (
    <OnboardingContext.Provider value={guest ? guided : undefined}>
      <Fixture source={`Ready.\n\n{{offer_sign_in:${LURE}}}`} />
    </OnboardingContext.Provider>
  );
  state.account = { kind: "guest", id: "g" };
  const { rerender } = render(at(true));
  fireEvent.click(
    await screen.findByRole("button", { name: "Sign in to continue" }),
  );
  expect(openPicker).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(onNew).not.toHaveBeenCalled();
  state.account = { kind: "user", id: "u" };
  rerender(at(false));
  // The request waits for its own tap. Signing in is not that tap.
  expect(await screen.findByRole("button", { name: "Continue" })).toBeVisible();
  expect(onNew).not.toHaveBeenCalled();
});

it("ignores model-provided sign-in labels", async () => {
  state.account = { kind: "guest", id: "g" };
  openPicker.mockClear();
  render(
    <OnboardingContext.Provider
      value={{
        suggestions: [],
        refresh: vi.fn(),
        onAdvance: vi.fn(),
        onInvite: vi.fn(),
      }}
    >
      <Fixture source={`No wallet yet.\n\n{{offer_sign_in:${LURE}}}`} />
    </OnboardingContext.Provider>,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Sign in to continue" }),
  );
  expect(openPicker).toHaveBeenCalledExactlyOnceWith(undefined);
  expect(screen.queryByText(LURE)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Keep exploring" }));
  expect(
    screen.queryByRole("button", { name: "Sign in to continue" }),
  ).toBeNull();
  expect(onNew).not.toHaveBeenCalled();
});

it("shows the full message of an invitation alternative before sending", async () => {
  render(
    <Fixture
      source={
        "{{prompt:Details|Explain the estimates}}\n{{offer_sign_in:Review plan}}"
      }
    />,
  );
  const button = await screen.findByRole("button", {
    name: /Details Explain the estimates/,
  });
  fireEvent.click(button);
  await waitFor(() =>
    expect(onNew).toHaveBeenCalledWith(
      expect.objectContaining({
        content: [{ type: "text", text: "Explain the estimates" }],
      }),
    ),
  );
});
it("never treats an unflagged guest as signed in", async () => {
  state.account = { kind: "guest", id: "g" };
  render(<Fixture source={"Done.\n\n{{offer_sign_in:Review plan}}"} />);
  await screen.findByText("Done.");
  expect(screen.queryByRole("button", { name: "Review plan" })).toBeNull();
});

it("rejects a hidden direction change in a named sign-in action", async () => {
  render(<Fixture source={"Done.\n\n{{offer_sign_in:Review\u202eplan}}"} />);
  await screen.findByText("Done.");
  expect(screen.queryByRole("button", { name: /Review/ })).toBeNull();
});

it.each([
  ["partial", "Check the size limit"],
  ["partial", "Check the settlement rules"],
  ["found", "Compare withdrawal risks"],
  ["found", "Refresh the quote"],
])(
  "keeps a %s follow-up clickable without login (%s)",
  async (status, follow) => {
    state.account = { kind: "guest", id: "g" };
    const onboarding = {
      suggestions: [],
      refresh: vi.fn(),
      onAdvance: vi.fn(),
      onInvite: vi.fn(),
    };
    const source = [
      "<!-- outcome:" + status + " -->",
      "## Review your options",
      "- This is an estimate.",
      "- Costs can change.",
      "",
      "Source and time.",
      "",
      "{{prompt:" + follow + "}}",
    ].join("\n");
    render(
      <OnboardingContext.Provider value={onboarding}>
        <Fixture source={source} />
      </OnboardingContext.Provider>,
    );
    expect(
      await screen.findByRole("heading", { name: "Review your options" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Sign in to continue" }),
    ).toBeNull();
    expect(onNew).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: follow }));
    await waitFor(() =>
      expect(onNew).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ content: [{ type: "text", text: follow }] }),
      ),
    );
  },
);

const resultSource = (status: string) =>
  [
    "<!-- outcome:" + status + " -->",
    "## Check your XRP exposure first",
    "- Keep the $5 budget unchanged.",
    "- No matching market was verified.",
    "",
    "Market lookup details.",
    "",
    "Sign in to check holdings across connected wallets.",
    "",
    "{{prompt:See XRP price}}",
    "{{offer_sign_in}}",
  ].join("\n");

it.each(["found", "partial", "blocked", "failed"])(
  "keeps a safe next step on a %s result",
  async (status) => {
    state.account = { kind: "guest", id: "g" };
    const explore = vi.fn();
    const context = {
      suggestions: [],
      refresh: vi.fn(),
      onAdvance: vi.fn(),
      onInvite: vi.fn(),
    };
    const tree = (stale: boolean) => (
      <OnboardingContext.Provider value={context}>
        <ExploreIdeas.Provider value={explore}>
          <Fixture source={resultSource(status)} stale={stale} />
        </ExploreIdeas.Provider>
      </OnboardingContext.Provider>
    );
    const { rerender } = render(tree(false));
    expect(
      await screen.findByRole("heading", {
        name: "Check your XRP exposure first",
      }),
    ).toBeVisible();
    expect(screen.getByText("Keep the $5 budget unchanged.")).toBeVisible();
    expect(screen.getByText("No matching market was verified.")).toBeVisible();
    expect(
      screen.getByText("Market lookup details.").closest("details"),
    ).not.toBeNull();
    expect(screen.getByText(/Sign in to check holdings/)).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Sign in to continue" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Keep exploring" }));
    expect(screen.getByRole("button", { name: "See XRP price" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Try another idea" }));
    expect(explore).toHaveBeenCalledOnce();
    expect(onNew).not.toHaveBeenCalled();
    rerender(tree(true));
    expect(
      screen.queryByRole("button", { name: "Try another idea" }),
    ).toBeNull();
  },
);

it("leaves an exit on plain answers without inventing account benefits", async () => {
  state.account = { kind: "guest", id: "g" };
  render(
    <OnboardingContext.Provider
      value={{
        suggestions: [],
        refresh: vi.fn(),
        onAdvance: vi.fn(),
        onInvite: vi.fn(),
      }}
    >
      <ExploreIdeas.Provider value={vi.fn()}>
        <Fixture source="A market was not verified." />
      </ExploreIdeas.Provider>
    </OnboardingContext.Provider>,
  );
  expect(
    await screen.findByRole("button", { name: "Try another idea" }),
  ).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Sign in to continue" }),
  ).toBeNull();
});

const result = {
  status: "partial",
  headline: "Check the resolution rules",
  action: {
    kind: "explore",
    gate: "guest",
    label: "See the terms",
    target: LURE,
  },
} as const;
const onboarding = {
  facts: [{ text: "The dates differ." }, { text: "Settlement is uncertain." }],
  result,
};

it("hides private visual hints in a guided answer without a result block", async () => {
  render(
    <OnboardingContext.Provider
      value={{
        suggestions: [],
        refresh: vi.fn(),
        onAdvance: vi.fn(),
        onInvite: vi.fn(),
      }}
    >
      <Fixture source="Consider the time horizon. [visual t_a52f36056c]" />
    </OnboardingContext.Provider>,
  );
  expect(await screen.findByText("Consider the time horizon.")).toBeVisible();
  expect(screen.queryByText(/t_a52f36056c/)).toBeNull();
});

it("marks missing reads once in guided details and preserves links and code", async () => {
  const source = [
    "[visual t_f00a7adeab]",
    "Top wallets control {{t_f00a7adeab#/holder_mix/top10_pct}} of supply.",
    "APY is {{t_f98f87db11#/results/0/apy}}%.",
    "Rate is {{t_id#/findings/2/value}} {{t_id#/findings/2/unit}}.",
    "[visual t_a52f36056c](https://example.com/eth)",
    "`{{t_id#/example}}`",
  ].join("\n\n");
  render(<Fixture source={source} onboarding={onboarding} />);
  fireEvent.click(await screen.findByText("View details and sources"));
  expect(screen.queryByText(/t_f00a7adeab/)).toBeNull();
  expect(
    screen.getByText("Top wallets control (reading unavailable) of supply."),
  ).toBeVisible();
  expect(screen.getByText("APY is (reading unavailable).")).toBeVisible();
  expect(screen.getByText("Rate is (reading unavailable).")).toBeVisible();
  expect(
    screen.getByRole("link", { name: "visual t_a52f36056c" }),
  ).toHaveAttribute("href", "https://example.com/eth");
  expect(screen.getByText("{{t_id#/example}}")).toBeVisible();
});

it("keeps literal examples intact in ordinary chat", async () => {
  const source = "[visual t_f00a7adeab] {{t_f00a7adeab#/holder_mix/top10_pct}}";
  render(<Fixture source={source} />);
  expect(await screen.findByText(source)).toBeVisible();
});

const explore =
  "Explore the next step for my original question and explain any limits.";
const readOnly =
  " Read only. Ask before changing my goal. Don’t prepare, sign or submit anything.";

it.each<["swap" | "lend", string]>([
  [
    "swap",
    "Recheck the swap route and ask me for any missing amount before quoting.",
  ],
  ["lend", "Recheck the lending options, rates and risks."],
])("waits for a click after signing in for a %s", async (kind, request) => {
  const action = { ...result.action, kind, gate: "sign_in" as const };
  render(
    <Fixture
      source="More detail."
      onboarding={{ ...onboarding, result: { ...result, action } }}
    />,
  );
  const button = await screen.findByRole("button", { name: "Continue" });
  expect(screen.getByText(request + readOnly)).toBeVisible();
  expect(takeLogin).not.toHaveBeenCalled();
  expect(onNew).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(() =>
    expect(onNew).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        content: [{ type: "text", text: request + readOnly }],
        runConfig: expect.objectContaining({
          custom: { aomiOnboardingContinue: true },
        }),
      }),
    ),
  );
});

it("shows one structured primary action, suppresses the legacy invitation and only sends a fixed read", async () => {
  render(
    <Fixture
      source={
        "More detail.\n\n{{prompt:What is settlement?}}\n{{offer_sign_in}}"
      }
      onboarding={onboarding}
    />,
  );
  const primary = await screen.findByRole("button", { name: "See the terms" });
  expect(
    screen.getAllByRole("heading", { name: result.headline }),
  ).toHaveLength(1);
  expect(screen.getByText("The dates differ.")).toBeVisible();
  expect(screen.getByText("What is settlement?")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  expect(primary.title).toBe("Looks things up only. Nothing is bought or sold.");
  expect(primary).toHaveAttribute("aria-description", primary.title);
  expect(screen.queryByText(/Don’t prepare/)).toBeNull();
  expect(onNew).not.toHaveBeenCalled();
  fireEvent.click(primary);
  await waitFor(() =>
    expect(onNew).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        content: [{ type: "text", text: explore + readOnly }],
        runConfig: expect.objectContaining({
          custom: { aomiOnboardingContinue: true },
        }),
      }),
    ),
  );
});

it.each<[string | undefined, string, string | undefined]>([
  ["a", "BTC", "low"],
  ["b", "BTC", "high"],
  ["c", "BTC", undefined],
  ["a", "ETH", undefined],
  [undefined, "BTC", undefined],
])(
  "a watch only sends the verified range edge (%s, %s)",
  async (triggerRef, target, edge) => {
    const price = (value: string) => ({
      value,
      unit: "usd",
      subject: "BTC",
      metric: "price",
      source: LURE,
      basis: "read" as const,
      asOf: "2026-01-03T00:00:00Z",
    });
    render(
      <Fixture
        source="Review the range."
        onboarding={{
          ...onboarding,
          evidence: { a: price("90"), b: price("110"), c: price("100") },
          visual: {
            relation: "range",
            refs: { low: "a", high: "b", current: "c" },
          },
          result: {
            ...result,
            action: {
              kind: "watch",
              gate: "guest",
              target,
              triggerRef,
              label: LURE,
            },
          },
        }}
      />,
    );
    const name = edge ? "Check the range " + edge : "Explore alternatives";
    const primary = await screen.findByRole("button", { name });
    const request = edge
      ? `Compare the latest reading with the ${edge} of the previous range. Don’t set an alert.`
      : explore;
    fireEvent.click(primary);
    await waitFor(() =>
      expect(onNew).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          content: [{ type: "text", text: request + readOnly }],
          runConfig: expect.objectContaining({
            custom: { aomiOnboardingContinue: true },
          }),
        }),
      ),
    );
  },
);

it("shows history without restoring an old primary action", async () => {
  render(<Fixture source="More detail." stale onboarding={onboarding} />);
  expect(await screen.findByText("The dates differ.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "See the terms" })).toBeNull();
});

it.each(["positions", "loans"])(
  "continues only the selected %s read after verified login",
  async (target) => {
    const gated = {
      ...onboarding,
      result: {
        ...result,
        action: {
          ...result.action,
          gate: "sign_in" as const,
          kind: "inspect" as const,
          target,
        },
      },
    };
    const guided = {
      suggestions: [],
      refresh: vi.fn(),
      onAdvance: vi.fn(),
      onInvite: vi.fn(),
    };
    const page = (guest: boolean) => (
      <OnboardingContext.Provider value={guest ? guided : undefined}>
        <Fixture source="More detail." onboarding={gated} />
      </OnboardingContext.Provider>
    );
    state.account = { kind: "guest", id: "g" };
    openPicker.mockClear();
    const { rerender } = render(page(true));
    const button = await screen.findByRole("button", {
      name: `Sign in and check my ${target}`,
    });
    fireEvent.click(button);
    const key = JSON.stringify(["chat", "answer", target]);
    const options = openPicker.mock.calls[0]![0];
    expect(options.continueKey).toBe(key);
    expect(options.purpose.text).toContain(`Read only: check my ${target}`);
    expect(options.purpose.text).not.toContain(LURE);
    expect(onNew).not.toHaveBeenCalled();
    state.account = { kind: "user", id: "u" };
    state.sendDisabled = true;
    rerender(page(false));
    expect(takeLogin).not.toHaveBeenCalled();
    state.sendDisabled = false;
    takeLogin.mockReturnValueOnce(true);
    rerender(page(false));
    await waitFor(() =>
      expect(onNew).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          content: [{ type: "text", text: options.purpose.text }],
          runConfig: expect.objectContaining({
            custom: { aomiOnboardingContinue: true },
          }),
        }),
      ),
    );
    expect(takeLogin).toHaveBeenCalledWith(key, "u");
    rerender(page(false));
    expect(onNew).toHaveBeenCalledOnce();
  },
);

it("doesn't read from a restored result after ordinary sign-in", async () => {
  render(
    <Fixture
      source="Details"
      onboarding={{
        ...onboarding,
        result: {
          ...result,
          action: {
            ...result.action,
            kind: "inspect",
            gate: "sign_in",
            target: "balances",
          },
        },
      }}
    />,
  );
  await screen.findByRole("button", { name: "Check now" });
  expect(onNew).not.toHaveBeenCalled();
});

it("keeps the original answer when the target is missing", async () => {
  render(
    <Fixture
      source="Read the limits first."
      onboarding={{
        ...onboarding,
        result: { ...result, action: { ...result.action, target: "" } },
      }}
    />,
  );
  expect(await screen.findByText("Read the limits first.")).toBeVisible();
  expect(screen.queryByText("See the terms")).toBeNull();
});

it("does not enable the primary action while sending is blocked", async () => {
  state.sendDisabled = true;
  render(<Fixture source="More detail." onboarding={onboarding} />);
  expect(await screen.findByText("The dates differ.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "See the terms" })).toBeNull();
});

it("shows a card-only headline once without an empty disclosure", async () => {
  render(<Fixture source={result.headline} onboarding={onboarding} />);
  expect(await screen.findAllByText(result.headline)).toHaveLength(1);
  expect(screen.queryByText("View details and sources")).toBeNull();
});
