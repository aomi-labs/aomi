import { render, screen } from "@testing-library/react";
import {
  AssistantRuntimeProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { expect, it, vi } from "vitest";
import {
  CONTINUE_REQUEST,
  ideaMessage,
  OnboardingContext,
  type Onboarding,
} from "@/frame/onboarding";

vi.mock("./capability-message-text", () => ({
  CapabilityMessageText: ({ text }: { text: string }) => <span>{text}</span>,
}));
import {
  GuidedQuestionText,
  HELP_REQUEST,
  useRequestLabel,
} from "./guided-question";

const guest: Onboarding = {
  suggestions: [],
  refresh: () => {},
  onAdvance: () => {},
  onInvite: () => {},
};
const LEND =
  "Recheck the lending options, rates and risks. Read only. Ask before changing my goal. Don’t prepare, sign or submit anything.";

function Question() {
  const label = useRequestLabel();
  return (
    <MessagePrimitive.Root>
      <h2>
        {label ?? (
          <MessagePrimitive.Parts components={{ Text: GuidedQuestionText }} />
        )}
      </h2>
    </MessagePrimitive.Root>
  );
}
/** A saved chat as it comes back after a reload. */
function Page({ text, guided = true }: { text: string; guided?: boolean }) {
  const messages: ThreadMessageLike[] = [
    {
      id: "answer",
      role: "assistant",
      content: "Rates found.",
      metadata: {
        custom: {
          aomiOnboarding: {
            result: {
              status: "found",
              headline: "Rates found",
              action: {
                kind: "lend",
                gate: "guest",
                target: "USDC",
                label: "See the terms",
              },
            },
          },
        },
      },
    },
    { id: "question", role: "user", content: text },
  ];
  const runtime = useExternalStoreRuntime({
    messages,
    onNew: async () => {},
    convertMessage: (message: ThreadMessageLike) => message,
  });
  return (
    <OnboardingContext.Provider value={guided ? guest : undefined}>
      <AssistantRuntimeProvider runtime={runtime}>
        <ThreadPrimitive.Root>
          <ThreadPrimitive.Messages
            components={{ UserMessage: Question, AssistantMessage: () => null }}
          />
        </ThreadPrimitive.Root>
      </AssistantRuntimeProvider>
    </OnboardingContext.Provider>
  );
}
const question = () => screen.getByRole("heading");

it.each([
  // The answer that offered the button gave it its name.
  [LEND, "See the terms"],
  [CONTINUE_REQUEST, "Continue"],
])("shows a guest the button that sent a fixed request", (text, label) => {
  render(<Page text={text} />);
  expect(question().textContent).toBe(label);
});

it("shows what a person wrote, even when it is close to a request", () => {
  const text = LEND.replace("rates", "fees");
  render(<Page text={text} />);
  expect(question()).toHaveTextContent(text);
});

it("shows the request itself in ordinary chat", () => {
  render(<Page guided={false} text={LEND} />);
  expect(question()).toHaveTextContent(LEND);
});

it("puts the story and its figure under the question", () => {
  const story = ideaMessage({
    label: "Funding turns negative",
    prompt: "Are the shorts right?",
    url: "https://example.com/story",
    context: "−0.01% per 8h",
    source: "Venue",
  });
  render(<Page text={`${story}\n\n${HELP_REQUEST}`} />);
  expect(screen.getByText("Are the shorts right?")).toBeVisible();
  expect(
    screen.getByRole("link", { name: "Funding turns negative" }),
  ).toHaveAttribute("href", "https://example.com/story");
  expect(screen.getByText("−0.01% per 8h · Venue")).toBeVisible();
  expect(screen.getByText("Help me decide")).toBeVisible();
  expect(question()).not.toHaveTextContent("case for and against");
});

it("keeps every paragraph of a longer question", () => {
  render(<Page text={"First.\n\nStory of my life: second."} />);
  expect(question()).toHaveTextContent("First. Story of my life: second.");
});
