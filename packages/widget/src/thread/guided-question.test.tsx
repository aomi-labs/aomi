import { render, screen } from "@testing-library/react";
import {
  AssistantRuntimeProvider,
  MessagePrimitive,
  ThreadPrimitive,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from "@assistant-ui/react";
import { describe, expect, it, vi } from "vitest";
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
function Page({
  text,
  guided = true,
  gate = "guest",
}: {
  text: string;
  guided?: boolean;
  gate?: "guest" | "sign_in";
}) {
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
                gate,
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

const LOANS =
  "Read only: check my loans relevant to this question in authorized wallets. Explain any missing access. Don’t prepare, stage, sign or submit anything.";

describe.each([
  ["a guest", true],
  ["a signed-in person", false],
])("to %s", (_, guided) => {
  it.each([
    // The answer that offered the button gave it its name.
    [LEND, "See the terms"],
    [CONTINUE_REQUEST, "Continue"],
    [LOANS, "Sign in and check my loans"],
  ])("shows the button that sent a fixed request", (text, label) => {
    render(<Page guided={guided} text={text} />);
    expect(question().textContent).toBe(label);
  });

  it.each([
    LEND.replace("rates", "fees"),
    `${LEND} Thanks.`,
    LEND.slice(0, LEND.indexOf(" Read only")),
    "Continue",
  ])("shows what a person wrote: %s", (text) => {
    render(<Page guided={guided} text={text} />);
    expect(question().textContent).toBe(text);
  });
});

it("names the button that was there after the sign-in", () => {
  render(<Page guided={false} gate="sign_in" text={LEND} />);
  expect(question().textContent).toBe("Continue");
});

it("sends everything an idea's card shows, and only that", () => {
  const idea = {
    label: "Copper token slides after mine reopens",
    prompt: "What happens to Copper next?",
    context: "Copper −8.03% change 24h",
    source: "DefiLlama · 2026-12-18 13:20 UTC",
    url: "https://news.example/copper",
  };
  expect(ideaMessage(idea)).toBe(
    [
      idea.prompt,
      `Story: “${idea.label}” ${idea.url}`,
      `Figure: ${idea.context} · ${idea.source}`,
    ].join("\n\n"),
  );
  expect(ideaMessage({ label: "A headline", prompt: "How?" })).toBe("How?");
  // A topic is only shown, and its source with it.
  expect(
    ideaMessage({
      label: "A headline",
      prompt: "How?",
      topic: "$1B in open bets",
      source: "Venue",
    }),
  ).toBe("How?");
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
