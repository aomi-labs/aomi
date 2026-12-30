import { useId, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { useLayer } from "./canvas";
import { placeOf, step, storyDial, turnTo } from "./dial";

export type GuidedStory = {
  /** The news headline. */
  label: string;
  /** The question in the white pill. */
  prompt: string;
  /** One line about the numbers. Shown whole, when there is no `data`. */
  context?: string;
  /** Up to two readings, such as "BTC $48,357.60". */
  data?: readonly string[];
  source?: string;
  url?: string;
};
export type GuidedStoriesProps = {
  stories: readonly GuidedStory[];
  index: number;
  onIndex: (index: number) => void;
  onPick: (index: number) => void;
  /** Stops picking. The dial still turns. */
  disabled: boolean;
  note?: string;
};

const readings = ({ data, context }: GuidedStory) =>
  data?.length ? data.slice(0, 2) : context ? [context] : [];
/** Longer words step down in size. They are never cut. */
const lengthOf = (text: string, long: number, longer: number) =>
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
  note,
}: GuidedStoriesProps) {
  const id = useId();
  const room = useRef<HTMLDivElement>(null);
  const ask = useRef<HTMLButtonElement>(null);
  const focus = useRef(false);
  const count = stories.length;
  const at = Math.max(0, Math.min(index, count - 1));
  const seen = useRef({ at, count });
  const dial = useRef({
    turned: at,
    spin: at,
    cards: [] as ArrayLike<Element>,
    fitted: "",
  });
  useLayoutEffect(() => {
    const before = seen.current;
    seen.current = { at, count };
    const wheel = dial.current;
    if (room.current) wheel.cards = room.current.children;
    if (before.count !== count) wheel.turned = wheel.spin = at;
    else if (before.at !== at)
      wheel.turned = turnTo(wheel.turned, before.at, at, count);
    // The card that was pressed is gone, so focus follows its story to the top.
    if (focus.current) ask.current?.focus({ preventScroll: true });
    focus.current = false;
  }, [at, count]);
  const cards = stories
    .map((other) => [other.label, ...readings(other)].join())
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
  const facts = readings(story);
  return (
    <section
      className="aomi-guided-stories"
      aria-labelledby={id}
      onKeyDown={onKeyDown}
    >
      <div className="aomi-guided-story" aria-live="polite">
        <div key={at} className="aomi-guided-in">
          <h2
            id={id}
            className="aomi-guided-headline"
            data-length={lengthOf(story.label, 80, 130)}
          >
            {story.label}
          </h2>
          {(facts.length > 0 || site) && (
            <p className="aomi-guided-meta">
              {facts.map((fact, i) => (
                <b key={i} data-length={lengthOf(fact, 48, 96)}>
                  {fact}
                </b>
              ))}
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
          aria-label={`${story.label}. ${story.prompt}`}
          disabled={disabled}
          onClick={() => onPick(at)}
        >
          {story.prompt}
        </button>
      </div>
      <div ref={room} className="aomi-guided-dial">
        {stories.map((other, i) => {
          const near = Math.abs(placeOf(i, at, count)) === 1;
          const [fact] = readings(other);
          return (
            <button
              key={i}
              type="button"
              className="aomi-guided-card"
              disabled={!near}
              aria-hidden={!near}
              onClick={() => turn(i)}
            >
              <i />
              <span>
                <em data-length={lengthOf(other.label, 38, 90)}>
                  {other.label}
                </em>{" "}
                {fact && <b data-length={lengthOf(fact, 24, 60)}>{fact}</b>}
              </span>
            </button>
          );
        })}
      </div>
      {note && (
        <p className="aomi-guided-note" role="status">
          {note}
        </p>
      )}
    </section>
  );
}
