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
import { OnboardingContext } from "@/frame/onboarding";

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
  sendDisabled: false,
}));
vi.mock("@aomi-labs/react", async (original) => ({
  ...(await original<typeof import("@aomi-labs/react")>()),
  useOptionalAomiRuntime: () => ({
    ...state,
    turnState: "complete",
    events: [],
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
}: {
  source?: string;
  running?: boolean;
  stale?: boolean;
}) {
  const messages: ThreadMessageLike[] = [
    { id: "q", role: "user", content: "My pools" },
    {
      id: "a",
      role: "assistant",
      content: source,
      metadata: {
        custom: { aomiTurnState: running ? "processing" : "complete" },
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

it("keeps a guest's plan and its action after sign-in", async () => {
  render(
    <Fixture
      source={[
        "Aave pays the most.",
        "~~~plan\nYou put in | $372 | USDC on Base\nAave APY now | 4.2% | variable\n~~~",
        "{{prompt:What can go wrong?}}\n{{offer_sign_in:Lend my $372}}",
      ].join("\n\n")}
    />,
  );
  expect(await screen.findByText("4.2%")).toBeVisible();
  expect(screen.getByText("What can go wrong?")).toBeVisible();
  expect(screen.queryByText(/\{\{/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Lend my $372" }));
  await waitFor(() =>
    expect(onNew).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        content: [{ type: "text", text: "Lend my $372" }],
      }),
    ),
  );
});

it("signs a guest in beside the plan without sending or preparing anything", async () => {
  const source =
    "Ready.\n\n~~~plan\nYou put in | $17.35 | your size\n~~~\n\n{{offer_sign_in:Review my plan}}";
  const guided = {
    suggestions: [],
    refresh: vi.fn(),
    onAdvance: vi.fn(),
    onInvite: vi.fn(),
  };
  const at = (guest: boolean) => (
    <OnboardingContext.Provider value={guest ? guided : undefined}>
      <Fixture source={source} />
    </OnboardingContext.Provider>
  );
  state.account = { kind: "guest", id: "g" };
  const { rerender } = render(at(true));
  fireEvent.click(
    await screen.findByRole("button", { name: "Review my plan" }),
  );
  expect(openPicker).toHaveBeenCalledExactlyOnceWith({
    purpose: {
      text: "Review my plan",
      plan: [expect.objectContaining({ value: "$17.35" })],
    },
  });
  expect(screen.getByText("$17.35")).toBeVisible();

  state.account = { kind: "user", id: "u" };
  rerender(at(false));
  expect(await screen.findByText("$17.35")).toBeVisible();
  // The action waits for its own tap. Signing in is not that tap.
  expect(screen.getByRole("button", { name: "Review my plan" })).toBeVisible();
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
