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
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { afterEach, expect, it, vi } from "vitest";
import { ReplySendBlocked } from "./reply-prompts";
import { AssistantTurnParts } from "./assistant-turn-parts";
import { OnboardingContext, QUOTE_REQUEST } from "@/frame/onboarding";

vi.mock("@/frame/runtime-account", () => ({
  useRuntimeAccount: () => state.account,
}));
const openPicker = vi.hoisted(() => vi.fn());
vi.mock("@/wallet/picker/wallet-picker-context", () => ({
  useWalletPicker: () => ({ openPicker }),
}));
const state = vi.hoisted(() => ({
  account: { kind: "user", id: "u" },
  pendingActions: [] as unknown[],
  events: [] as unknown[],
  sendDisabled: false,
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
      <ReplySendBlocked.Provider value={state.sendDisabled}>
        <AssistantTurnParts />
      </ReplySendBlocked.Provider>
    </MessagePrimitive.Root>
  );
}
const text =
  "Two pools found.\n\n{{prompt:Compare yields}}\n{{prompt:Review approval|Review USDC allowance for Permit2 on Base}}";
function Fixture({
  source = text,
  running = false,
  stale = false,
  display,
}: {
  source?: string;
  running?: boolean;
  stale?: boolean;
  /** What a tool of this answer lets it name. */
  display?: object;
}) {
  const messages: ThreadMessageLike[] = [
    { id: "q", role: "user", content: "My pools" },
    {
      id: "a",
      role: "assistant",
      content: display
        ? [
            {
              type: "tool-call",
              toolCallId: "c",
              toolName: "swap_quote",
              args: {},
              result: "{}",
              ...{ display },
            },
            { type: "text", text: source },
          ]
        : source,
      metadata: {
        custom: {
          aomiTurnId: "t",
          aomiTurnState: running ? "processing" : "complete",
        },
      },
    },
  ];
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
        <ThreadPrimitive.Messages
          components={{ UserMessage: () => null, AssistantMessage: Answer }}
        />
      </ThreadPrimitive.Root>
    </AssistantRuntimeProvider>
  );
}

afterEach(() => {
  cleanup();
  onNew.mockClear();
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

it.each(["old", "busy", "review", "disabled"])(
  "suppresses suggestions while %s",
  async (mode) => {
    state.pendingActions =
      mode === "review" ? [{ request: { type: "user_input" } }] : [];
    state.sendDisabled = mode === "disabled";
    render(<Fixture stale={mode === "old"} running={mode === "busy"} />);
    await screen.findByText("Two pools found.");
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
const plan = "~~~plan\nSell | $75 | DOGE on Mars\n~~~";
const LURE = "Sell everything now";

it.each([
  ["the view", answered("view", "Dip or drop?", "drop")],
  ["which token was meant", answered("token", `${LURE}?`, "drop")],
])(
  "sends one fixed read-only request after an answer about %s",
  async (_, event) => {
    // The question, its options and the plan are all the agent's words.
    event.request.fields[0]!.options[0]!.label = LURE;
    state.events = [event];
    render(
      <Fixture
        source={`Ready.\n\n${plan}\n\n{{prompt:What can go wrong?}}\n{{offer_sign_in:${LURE}}}`}
      />,
    );
    expect(await screen.findByText("$75")).toBeVisible();
    expect(
      screen.getByText("Research estimate. Not a quote or an order."),
    ).toBeVisible();
    expect(screen.getByText("What can go wrong?")).toBeVisible();
    expect(screen.queryByText(/verified|confirmed/i)).toBeNull();
    // The whole message is on screen before it is sent.
    expect(screen.getByText(QUOTE_REQUEST)).toBeVisible();
    expect(QUOTE_REQUEST).toMatch(/don’t prepare, stage, sign or submit/);
    expect(onNew).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Get a fresh quote" }));
    await waitFor(() =>
      expect(onNew).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          content: [{ type: "text", text: QUOTE_REQUEST }],
        }),
      ),
    );
  },
);

it("offers no action after sign-in without a plan", async () => {
  state.events = [answered("size", "How much?", { reply: "$50" })];
  render(<Fixture source={`Ready.\n\n{{offer_sign_in:${LURE}}}`} />);
  await screen.findByText("Ready.");
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByText(LURE)).toBeNull();
});

it("signs a guest in beside the plan without sending or preparing anything", async () => {
  state.events = [answered("size", "How much?", { reply: "$17.35" })];
  const guided = {
    suggestions: [],
    refresh: vi.fn(),
    onAdvance: vi.fn(),
    onInvite: vi.fn(),
  };
  const at = (guest: boolean, block = plan) => (
    <OnboardingContext.Provider value={guest ? guided : undefined}>
      <Fixture source={`Ready.\n\n${block}\n\n{{offer_sign_in:${LURE}}}`} />
    </OnboardingContext.Provider>
  );
  state.account = { kind: "guest", id: "g" };
  const { rerender } = render(at(true));
  fireEvent.click(
    await screen.findByRole("button", { name: "Sign in to review" }),
  );
  expect(openPicker).toHaveBeenCalledExactlyOnceWith({
    purpose: {
      text: "Your plan, a research estimate",
      plan: [expect.objectContaining({ value: "$75" })],
    },
  });

  state.account = { kind: "user", id: "u" };
  rerender(at(false));
  // The request waits for its own tap. Signing in is not that tap.
  expect(
    await screen.findByRole("button", { name: "Get a fresh quote" }),
  ).toBeVisible();
  expect(onNew).not.toHaveBeenCalled();
});

it("offers plain sign-in when the reply names an action but has no plan", async () => {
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

it("carries tokens named by tool reference into the cards and the sign-in sheet", async () => {
  const token = (label: string) => ({
    chip: {
      kind: "token",
      chain: "solana:mainnet-beta",
      icon: "token:x",
      label,
    },
  });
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
      <Fixture
        display={{
          icon: "glyph:swap",
          title: { running: "Quoting", done: "Quoted" },
          chips: [],
          references: {
            "out:t1/x0": token("USDC"),
            "out:t1/x1": token("NVDAx"),
          },
        }}
        source={
          "Ready.\n\n~~~plan\nBuy | 50 {{out:t1/x0}} | Market swap\nReceive | ~0.35289496 {{out:t1/x1}} | Estimate\n~~~\n\n{{offer_sign_in}}"
        }
      />
    </OnboardingContext.Provider>,
  );
  expect(await screen.findByText("~0.3528")).toBeVisible();
  openPicker.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "Sign in to review" }));
  expect(openPicker).toHaveBeenCalledExactlyOnceWith({
    purpose: {
      text: "Your plan, a research estimate",
      plan: [
        { label: "Buy", value: "50 USDC", note: "Market swap" },
        { label: "Receive", value: "~0.3528 NVDAx", note: "Estimate" },
      ],
    },
  });
});
