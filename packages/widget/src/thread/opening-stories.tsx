import { useRef, useState } from "react";
import {
  useComposerRuntime,
  useThread,
  useThreadRuntime,
} from "@assistant-ui/react";
import { useCapabilityComposer } from "@/composer/capability-composer/provider";
import { useThreadSafety } from "@/controls/safety-select";
import { useComposerControl } from "@/frame/aomi-frame";
import { GuidedChoice } from "@/frame/guided";
import { Stories } from "@/frame/guided/scene";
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

// Only replace the invitation added by Edge to a generated news question.
// A pair of event outcomes, for example, says nothing about price direction.
function viewQuestion({ prompt, url, candidateActions }: Story) {
  const invitation = " Ask my view first, then help me decide.";
  if (!url || !prompt.endsWith(invitation) || !Array.isArray(candidateActions))
    return;
  const intents = candidateActions.map((pair) => pair?.intent);
  if (intents.includes("bullish") && intents.includes("bearish"))
    return prompt.slice(0, -invitation.length);
}

export function OpeningStories({ onboarding }: { onboarding: Onboarding }) {
  const composerRuntime = useComposerRuntime();
  const thread = useThreadRuntime();
  const { hostError } = useCapabilityComposer();
  const { sendDisabled } = useComposerControl();
  const safety = useThreadSafety();
  const busy = useThread(
    (thread) => thread.isDisabled || thread.isLoading || thread.isRunning,
  );
  const first = useThread((state) => state.messages.length === 0);
  const sky = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(-1);
  const [selected, select] = useState<Story>();
  const [showTopics, setShowTopics] = useState(false);
  const [sent, setSent] = useState(false);
  const disabled = Boolean(
    busy || sendDisabled || safety?.busy || hostError || (sent && first),
  );
  const stories = onboarding.suggestions.length;
  const topics = showTopics || !stories;

  async function send(story: Story, answer?: string) {
    if (disabled) return;
    if (answer) setSent(true);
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

  // A new batch may have replaced this story while the visitor was reading.
  const question =
    first &&
    selected &&
    onboarding.suggestions.includes(selected) &&
    viewQuestion(selected);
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
      <h1 id="aui-ideas-title" className="aui-ideas-title">
        {onboarding.headline ?? "What’s on your mind this week?"}
      </h1>
      <p className="aui-ideas-note">
        {topics
          ? "Pick a question to edit, or ask your own."
          : "Pick a story. Aomi helps you decide what to do about it."}
      </p>
      <div className="aui-ideas-deck">
        {/* Each story is one bundle of lines and one pearl. They are there from
            the first moment, whether or not today's stories have arrived. */}
        <Stories
          anchor={sky}
          active={active < stories ? active : -1}
          count={Math.max(3, stories)}
        />
        <div ref={sky} className="aui-ideas-sky" aria-hidden="true" />
        {!topics && (
          <div
            key={onboarding.suggestions[0]!.prompt}
            className="aui-ideas-cards"
          >
            {onboarding.suggestions.map((story, index) => {
              const { label, topic, context, source, url } = story;
              const localQuestion = first && viewQuestion(story);
              const prompt = localQuestion || story.prompt;
              return (
                <div
                  key={story.prompt}
                  className="aui-idea"
                  onPointerEnter={() => setActive(index)}
                  onPointerLeave={() => setActive(-1)}
                  onFocus={() => setActive(index)}
                  onBlur={() => setActive(-1)}
                >
                  <button
                    type="button"
                    className="aui-idea-open"
                    aria-label={label}
                    disabled={disabled}
                    onClick={() => {
                      if (localQuestion) {
                        setActive(-1);
                        select(story);
                      } else void send(story);
                    }}
                  >
                    <span className="aui-idea-text">
                      <span className="aui-idea-title">{label}</span>
                      {prompt !== label && (
                        <span className="aui-idea-prompt">{prompt}</span>
                      )}
                    </span>
                    {(context || topic) && (
                      <span className="aui-idea-figure">
                        {context ?? topic}
                      </span>
                    )}
                  </button>
                  {(source || url) && (
                    <p className="aui-idea-source">
                      {source}
                      {source && url && " · "}
                      {url && (
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer nofollow"
                          aria-label={`Read the story: ${label}`}
                        >
                          {new URL(url).hostname.replace(/^www\./, "")}
                        </a>
                      )}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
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
