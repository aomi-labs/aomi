import { useEffect, useState } from "react";
import { useThread, useThreadRuntime } from "@assistant-ui/react";
import { useGuestQuestion } from "@/composer/guest-questions";
import { useCapabilityComposer } from "@/composer/capability-composer/provider";
import { useThreadSafety } from "@/controls/safety-select";
import { useComposerControl } from "@/frame/aomi-frame";
import { GuidedChoice, GuidedStories } from "@/frame/guided";
import { HELP } from "@/frame/guided-rates";
import {
  hasStories,
  ideaMessage,
  StoriesNote,
  type Onboarding,
} from "@/frame/onboarding";
import { HELP_REQUEST } from "./guided-question";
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

// Only strip the invitation on a marked story, never in the visitor's words.
function viewQuestion({ prompt, url, askView }: Story) {
  const invitation = " Ask my view first, then help me decide.";
  if (askView === true && url && prompt.endsWith(invitation))
    return prompt.slice(0, -invitation.length);
}

export const questionOf = (story: Story) => viewQuestion(story) ?? story.prompt;

/** What the dial holds: today's stories, or the starters until there are any. */
const starters: readonly Story[] = STARTERS.map((text) => ({
  label: text,
  prompt: text,
}));
export const onDial = (stories: readonly Story[]) =>
  stories.length ? stories : starters;

/** A batch that comes or goes waits until nobody is turning the dial. */
export function useCalmDial(live: Onboarding) {
  const [shown, show] = useState(live);
  const [turning, setTurning] = useState<object>();
  useEffect(() => {
    if (!turning) return;
    const rest = setTimeout(() => setTurning(undefined), 1500);
    return () => clearTimeout(rest);
  }, [turning]);
  const same =
    onDial(live.suggestions) === onDial(shown.suggestions) || !turning;
  if (same && shown !== live) show(live);
  return {
    onboarding: same ? live : shown,
    turned: () => setTurning({}),
  };
}

/** Every question a guest can be offered: today's stories, then the starters. */
export const guestQuestions = (stories: readonly Story[]) => [
  ...new Set([...stories.map(questionOf), ...STARTERS]),
];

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
  select: (story: Story) => void;
}) {
  const guest = useGuestQuestion();
  const thread = useThreadRuntime();
  const { hostError } = useCapabilityComposer();
  const { sendDisabled } = useComposerControl();
  const safety = useThreadSafety();
  const busy = useThread(
    (thread) => thread.isDisabled || thread.isLoading || thread.isRunning,
  );
  const first = useThread((state) => state.messages.length === 0);
  const [sent, setSent] = useState(false);
  const disabled = Boolean(
    busy || sendDisabled || safety?.busy || hostError || sent,
  );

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
            { id: "help", label: HELP },
          ]}
          disabled={disabled}
          onPick={(choice) =>
            void send(
              story,
              choice === "help" ? HELP_REQUEST : `My view: ${choice}`,
            )
          }
        >
          <p>
            Choose a view to send with this story, or ask your own question
            below.
          </p>
        </GuidedChoice>
        <div className="my-3 flex gap-2">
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
  const title = onboarding.headline ?? "What’s on your mind this week?";
  const filled = onboarding.suggestions.length > 0;
  const stories = onDial(onboarding.suggestions);
  // With live figures the page is whole without the stories, and a short wait
  // needs no words where the question has a line. The composer's list says it too.
  const quiet =
    onboarding.suggestions.some(({ topic, source }) => topic && source) ||
    (onboarding.loading && !onboarding.slow && stories[index]?.topic);
  return (
    <section className="aui-ideas" aria-label={title}>
      {filled && <h1 className="sr-only">{title}</h1>}
      <GuidedStories
        title={filled ? undefined : title}
        note={
          !hasStories(onboarding) && !quiet && <News onboarding={onboarding} />
        }
        stories={stories.map((story) => ({
          ...story,
          prompt: questionOf(story),
          context: story.context ?? story.topic,
        }))}
        index={index}
        onIndex={onIndex}
        disabled={disabled}
        onPick={(at) => {
          const story = stories[at];
          if (!story || disabled) return;
          if (!filled) return guest?.pick(story.prompt);
          onIndex(at);
          if (first && viewQuestion(story)) select(story);
          else void send(story);
        }}
      />
    </section>
  );
}

function News({ onboarding }: { onboarding: Onboarding }) {
  const note = (
    <span>
      <StoriesNote {...onboarding} />
    </span>
  );
  if (onboarding.loading) return note;
  return (
    <>
      {note}
      <button
        type="button"
        onClick={(event) => {
          // This button leaves while the stories load. The question stays.
          event.currentTarget
            .closest("section")
            ?.querySelector<HTMLElement>(".aomi-guided-act")
            ?.focus();
          onboarding.refresh();
        }}
      >
        Try again
      </button>
    </>
  );
}

function focusQuestion(node: HTMLElement | null) {
  node?.focus();
}
