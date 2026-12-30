import { useState } from "react";
import {
  useComposerRuntime,
  useThread,
  useThreadRuntime,
} from "@assistant-ui/react";
import { useCapabilityComposer } from "@/composer/capability-composer/provider";
import { useThreadSafety } from "@/controls/safety-select";
import { useComposerControl } from "@/frame/aomi-frame";
import { GuidedChoice, GuidedStories } from "@/frame/guided";
import { ideaMessage, type Onboarding } from "@/frame/onboarding";
import { ArrowsClockwiseIcon } from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";

// Ways in that need no news. Tapping one fills the composer so the person can
// edit it before sending.
const STARTERS: readonly string[] = [
  "Can I try a small perp?",
  "Check a prediction market",
  "Compare lending rates",
  "Get a spot quote",
];

type Story = Onboarding["suggestions"][number];

// Keep the generated instruction in direct sends. Drop it when a view has
// already been supplied locally, and never put it in the white question box.
function questionText({ prompt, url, candidateActions }: Story) {
  const invitation = " Ask my view first, then help me decide.";
  return url && prompt.endsWith(invitation) && Array.isArray(candidateActions)
    ? prompt.slice(0, -invitation.length)
    : prompt;
}

function viewQuestion(story: Story) {
  const question = questionText(story);
  if (question === story.prompt) return;
  const intents = story.candidateActions?.map((pair) => pair?.intent);
  if (intents?.includes("bullish") && intents.includes("bearish"))
    return question;
}

export function OpeningStories({
  onboarding,
  index,
  onIndex,
  selected,
  select,
}: {
  onboarding: Onboarding;
  index: number;
  onIndex: (index: number) => void;
  selected?: Story;
  select: (story?: Story) => void;
}) {
  const composerRuntime = useComposerRuntime();
  const thread = useThreadRuntime();
  const { hostError } = useCapabilityComposer();
  const { sendDisabled } = useComposerControl();
  const safety = useThreadSafety();
  const busy = useThread(
    (thread) => thread.isDisabled || thread.isLoading || thread.isRunning,
  );
  const first = useThread((state) => state.messages.length === 0);
  const [showTopics, setShowTopics] = useState(false);
  const [sent, setSent] = useState(false);
  const disabled = Boolean(
    busy || sendDisabled || safety?.busy || hostError || sent,
  );
  const stories = onboarding.suggestions.length;
  const topics = showTopics || !stories;

  async function send(story: Story, answer?: string) {
    if (disabled) return;
    setSent(true);
    if (safety?.hasHeld() && !(await safety.commitHeld())) {
      setSent(false);
      return;
    }
    onboarding.onSuggestion?.();
    const text = ideaMessage(story);
    thread.append({
      role: "user",
      runConfig: {
        custom: { aomiCandidateActions: story.candidateActions },
      },
      content: [{ type: "text", text: answer ? `${text}\n\n${answer}` : text }],
    });
  }

  const question = selected && viewQuestion(selected);
  if (selected && question) {
    const story = { ...selected, prompt: question };
    return (
      <section
        className="aui-ideas"
        aria-label="Your view"
        tabIndex={-1}
        ref={focusQuestion}
      >
        <a
          className="aui-ideas-note underline"
          href={story.url}
          target="_blank"
          rel="noopener noreferrer nofollow"
        >
          {story.label}
        </a>
        <p className="type-meta">
          {[story.context, story.source].filter(Boolean).join(" · ")}
        </p>
        <GuidedChoice
          question={question}
          choices={[
            { id: "Bullish", label: "Bullish" },
            { id: "Bearish", label: "Bearish" },
            { id: "Uncertain", label: "Uncertain" },
            { id: "help", label: "Help me decide" },
          ]}
          disabled={disabled}
          onPick={(choice) =>
            void send(
              story,
              choice === "help"
                ? "Help me decide. Explain the case for and against with sources, then ask for my view."
                : `My view: ${choice}`,
            )
          }
        />
        <p>
          Choose a view to send with this story, or ask your own question below.
        </p>
        <div className="my-3 flex gap-2">
          <AomiButton
            disabled={safety?.busy}
            onClick={() => {
              setSent(false);
              select(undefined);
            }}
          >
            Back
          </AomiButton>
          <AomiButton
            disabled={disabled}
            onClick={() =>
              void send(story, "Skip my view. Just show me the facts.")
            }
          >
            Skip
          </AomiButton>
        </div>
      </section>
    );
  }
  return (
    <section className="aui-ideas" aria-labelledby="aui-ideas-title">
      <h1
        id="aui-ideas-title"
        className={topics ? "aui-ideas-title" : "sr-only"}
      >
        {onboarding.headline ?? "What’s on your mind this week?"}
      </h1>
      {topics && (
        <p className="aui-ideas-note">
          Pick a question to edit, or ask your own.
        </p>
      )}
      <div className="aui-ideas-deck">
        {!topics && (
          <GuidedStories
            stories={onboarding.suggestions.map((story) => ({
              label: story.label,
              prompt: questionText(story),
              context: story.context ?? story.topic,
              source: story.source,
              url: story.url,
            }))}
            index={index}
            onIndex={onIndex}
            disabled={disabled}
            onPick={(at) => {
              const story = onboarding.suggestions[at];
              if (!story || disabled) return;
              onIndex(at);
              if (first && viewQuestion(story)) select(story);
              else void send(story);
            }}
          />
        )}
        {topics && (
          <div className="aui-ideas-wait">
            {!stories && (
              <p role="status">
                {onboarding.loading
                  ? "Reading today’s markets."
                  : "Today’s stories didn’t load."}
              </p>
            )}
            <div role="group" aria-label="More ways to start">
              {STARTERS.map((text) => (
                <button
                  key={text}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setShowTopics(true);
                    composerRuntime.setText(text);
                  }}
                >
                  {text}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-wrap justify-center">
          {stories > 0 && (
            <button
              type="button"
              className="aui-ideas-refresh"
              onClick={() => setShowTopics(!topics)}
            >
              {topics ? "Back to stories" : "Explore by topic"}
            </button>
          )}
          {!showTopics || !stories ? (
            <button
              type="button"
              className="aui-ideas-refresh"
              onClick={onboarding.refresh}
              disabled={busy || onboarding.loading}
            >
              <ArrowsClockwiseIcon /> New ideas
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function focusQuestion(node: HTMLElement | null) {
  node?.focus();
}
