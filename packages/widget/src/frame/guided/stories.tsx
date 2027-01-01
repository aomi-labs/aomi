import {
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useLayer } from "./canvas";
import { placeOf, step, storyDial, turnTo } from "./dial";
import type { Onboarding } from "../onboarding";

type GuidedStory = Onboarding["suggestions"][number];
type GuidedStoriesProps = {
  stories: readonly GuidedStory[];
  index: number;
  onIndex: (index: number) => void;
  onPick: (index: number) => void;
  /** Stops picking. The dial still turns. */
  disabled: boolean;
  /** One title over every question, for ways to start that are not news. */
  title?: string;
  /** What stands under that title in place of a story's figure. */
  note?: ReactNode;
};

/** Longer words step down in size. */
export const lengthOf = (text: string, long: number, longer = Infinity) =>
  text.length > longer ? "longer" : text.length > long ? "long" : undefined;

function siteOf({ source, url }: GuidedStory) {
  if (source || !url) return source;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** News on a dial: one headline at the top and its neighbours beside it. */
export function GuidedStories({
  stories,
  index,
  onIndex,
  onPick,
  disabled,
  title,
  note,
}: GuidedStoriesProps) {
  const id = useId();
  const room = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const ask = useRef<HTMLButtonElement>(null);
  const focus = useRef(false);
  const count = stories.length;
  const at = Math.max(0, Math.min(index, count - 1));
  const seen = useRef({ at, count });
  const dial = useRef({
    turned: at,
    spin: at,
    past: 0,
    words: null as Element | null,
    cards: [] as ArrayLike<Element>,
    tallest: 0,
    fitted: "",
  });
  useLayoutEffect(() => {
    const before = seen.current;
    seen.current = { at, count };
    const wheel = dial.current;
    wheel.words = words.current;
    if (room.current) wheel.cards = room.current.children;
    if (before.count !== count) {
      // Other stories take the same places, and the planet stays as it lies.
      wheel.past += wheel.turned - at;
      wheel.turned = wheel.spin = at;
    } else if (before.at !== at)
      wheel.turned = turnTo(wheel.turned, before.at, at, count);
    // The card that was pressed is gone, so focus follows its story to the top.
    if (focus.current) ask.current?.focus({ preventScroll: true });
    focus.current = false;
  }, [at, count]);
  const cards = stories
    .map(({ label, context }) => `${label} ${context}`)
    .join("\n");
  useLayoutEffect(() => {
    dial.current.fitted = "";
  }, [cards]);
  useLayer(room, storyDial(dial.current));

  const story = stories[at];
  if (!story) return null;
  const turn = (to: number) => {
    if (to === at) return;
    focus.current = true;
    onIndex(to);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const by =
      event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!by || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    // The page behind the dial also turns on arrow keys.
    event.preventDefault();
    turn(step(at, by, count));
  };
  const site = siteOf(story);
  const Headline = title ? "h1" : "h2";
  return (
    <section
      className="aomi-guided-stories"
      aria-labelledby={id}
      onKeyDown={onKeyDown}
    >
      <div ref={words} className="aomi-guided-story" aria-live="polite">
        <div key={title ?? story.label} className="aomi-guided-in">
          <Headline
            id={id}
            className="aomi-guided-headline"
            data-length={lengthOf(title ?? story.label, 80, 130)}
          >
            {title ?? story.label}
          </Headline>
          {note && <p className="aomi-guided-meta aomi-guided-note">{note}</p>}
          {(story.context || site) && (
            <p className="aomi-guided-meta">
              {story.context && (
                <b data-length={lengthOf(story.context, 48, 96)}>
                  {story.context}
                </b>
              )}
              {site &&
                (story.url ? (
                  <a
                    href={story.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    aria-label={`Read the story: ${story.label}`}
                  >
                    {site}
                  </a>
                ) : (
                  <span>{site}</span>
                ))}
            </p>
          )}
        </div>
        <button
          ref={ask}
          type="button"
          className="aomi-guided-act"
          aria-label={title ? undefined : `${story.label}. ${story.prompt}`}
          disabled={disabled}
          onClick={() => onPick(at)}
        >
          {story.prompt}
        </button>
      </div>
      <div ref={room} className="aomi-guided-dial">
        {stories.map((other, i) => {
          const near = Math.abs(placeOf(i, at, count)) === 1;
          return (
            <button
              key={i}
              type="button"
              className="aomi-guided-card"
              disabled={!near}
              aria-hidden={!near}
              aria-label={[other.label, other.context]
                .filter(Boolean)
                .join(" ")}
              onClick={() => turn(i)}
            >
              <i />
              <span>
                {/* The dial cuts a headline that is too tall, and needs it whole
                    to fit it again. */}
                <em
                  data-length={lengthOf(other.label, 38)}
                  data-full={other.label}
                >
                  {other.label}
                </em>{" "}
                {other.context && (
                  <b data-length={lengthOf(other.context, 24, 60)}>
                    {other.context}
                  </b>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
