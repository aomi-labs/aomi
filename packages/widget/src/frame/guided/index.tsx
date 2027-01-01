import {
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { StageCanvas } from "./canvas";
import { Pearl } from "./pearl";
import { GuidedPicture } from "./picture";
import { Keyboard, keyPlace, type Key } from "./scene";
import { lengthOf } from "./stories";
import type { GuidedVisual } from "./series";

export { GuidedKeypad } from "./keypad";
export { GuidedAdvice } from "./advice";
export { GuidedStage } from "./stage";
export { GuidedStories } from "./stories";
export { GuidedWorking, type GuidedStep } from "./working";

type GuidedOutcomeProps = {
  status: "found" | "partial" | "blocked" | "failed";
  headline: string;
  facts: readonly string[];
  /** The checked data behind the answer. It gets a picture beside the words. */
  visual?: GuidedVisual;
  /** Details and actions. This component adds none of its own. */
  children: ReactNode;
};

/** Facts that are whole sentences read as one paragraph. */
const isProse = (facts: readonly string[]) =>
  facts.every((fact) => /[.!?…]["”’)]?$/.test(fact.trim()));

export function GuidedOutcome({
  status,
  headline,
  facts,
  visual,
  children,
}: GuidedOutcomeProps) {
  const staged = useContext(StageCanvas) !== undefined;
  const id = useId();
  return (
    <section
      className="aomi-guided"
      data-layout="split"
      data-kind="outcome"
      data-guided-result={status}
      aria-labelledby={id}
    >
      <div className="aomi-guided-split">
        <div className="aomi-guided-words">
          <h2
            id={id}
            className="aomi-guided-headline aomi-guided-in"
            data-length={lengthOf(headline, 60, 90)}
          >
            {headline}
          </h2>
          {facts.length > 0 && (
            <ul
              className="aomi-guided-prose aomi-guided-in"
              data-prose={isProse(facts) || undefined}
            >
              {facts.map((fact, index) => (
                <li key={index}>{fact} </li>
              ))}
            </ul>
          )}
          <div className="aomi-guided-body">{children}</div>
        </div>
        {(staged || visual) && <GuidedPicture visual={visual} />}
      </div>
    </section>
  );
}

type GuidedChoiceOption = {
  id: string;
  label: string;
  description?: string;
  /** A percentage: 4.4 means 4.4%. */
  rate?: number;
};

type GuidedChoiceProps = {
  question: string;
  choices: readonly GuidedChoiceOption[];
  /** The answer already picked, when the page is part of a longer form. */
  selected?: string;
  /** The checked data that came with the question. */
  visual?: GuidedVisual;
  onPick: (id: string) => void;
  disabled: boolean;
  /** What helps to choose. It stands under the question, on plain blue. */
  children?: ReactNode;
};

const isRate = (rate?: number): rate is number =>
  rate !== undefined && Number.isFinite(rate);
const formatRate = (rate: number) =>
  `${rate.toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

/** More rings for a higher rate, counted against the highest one shown. */
function Rings({ share }: { share: number }) {
  const count = Math.max(1, Math.round(share * 10));
  return (
    <span className="aomi-guided-rings" aria-hidden="true">
      <svg viewBox="-100 -100 200 200" fill="none" stroke="currentColor">
        {Array.from({ length: count }, (_, index) => (
          <circle
            key={index}
            r={18 + 8 * (index + 1)}
            opacity={0.95 - 0.6 * ((index + 1) / count)}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      <Pearl />
    </span>
  );
}

type Picture = "rates" | "keys" | "list";

/** The data that came with the choices decides the picture. Nothing is guessed
 * from the words. A fifth key needs a roomy page. */
function pictureFor(
  choices: readonly GuidedChoiceOption[],
  roomy: boolean,
): Picture {
  const few = choices.length > 1 && choices.length < 5;
  if (few && choices.every(({ rate }) => isRate(rate) && rate >= 0))
    return "rates";
  const fits = choices.every(({ label, description = "" }) =>
    description
      ? label.length < 31 && description.length < 45
      : label.length < 53,
  );
  const most = roomy ? 5 : 4;
  return choices.length > 0 && choices.length <= most && fits ? "keys" : "list";
}

/** Short answers sit around the pearl. Longer ones get a long key each, and the
 * pearl floats beside the first, furthest from the message box. */
function keysFor(choices: readonly GuidedChoiceOption[]) {
  const short =
    choices.length > 1 &&
    choices.length < 5 &&
    choices.every(
      ({ label, description = "", rate }) =>
        label.length < 9 && description.length < 11 && !(description && rate),
    );
  if (short) {
    const around = [
      { i: -1, j: 0 },
      { i: 0, j: -1 },
      { i: 1, j: 0 },
      { i: 0, j: 1 },
    ];
    const spots = choices.length === 2 ? [around[0]!, around[2]!] : around;
    return {
      gap: { i: 0, j: 0 },
      keys: choices.map((_, n): Key => ({ ...spots[n]!, wide: false })),
    };
  }
  const first = -(choices.length - 1) / 2;
  const keys = choices.map((_, n): Key => {
    const j = first + n;
    return { i: j / 2, j, wide: true };
  });
  return { gap: { i: keys[0]!.i + 2, j: keys[0]!.j }, keys };
}

/** Whether five keys fit beside the words with text that is easy to read. The
 * width is where stage.css puts the choices beside the words. */
function useRoomy(group: RefObject<HTMLElement | null>) {
  const [roomy, setRoomy] = useState(false);
  useLayoutEffect(() => {
    const page = group.current!.closest(".aomi-guided-page");
    if (!page || typeof ResizeObserver === "undefined") return;
    const measure = () =>
      setRoomy(page.clientWidth >= 1040 && page.clientHeight >= 700);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(page);
    return () => resized.disconnect();
  }, [group]);
  return roomy;
}

/** In one column the choices take the height that is left between the question
 * and the message box. When even the smallest do not fit, the page starts at the
 * question instead, so its choices and buttons are in view. */
function useRoomLeft(group: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const keys = group.current!;
    const page = keys.closest<HTMLElement>(".aui-thread-viewport");
    const form = keys.closest(".aui-guided-form, .aui-ideas");
    if (!page || !form || typeof ResizeObserver === "undefined") return;
    let arrived = false;
    const fit = () => {
      const box = keys.getBoundingClientRect();
      // An open trace or advice pushes the keys down. It does not make them
      // smaller.
      const paged = form.closest(".aui-paged");
      const opened = [
        paged?.querySelector(".aui-working-trace-body")?.parentElement,
        paged?.querySelector(".aomi-guided-advice[data-open]"),
      ].reduce((sum, el) => sum + (el?.getBoundingClientRect().height ?? 0), 0);
      const above =
        box.top - page.getBoundingClientRect().top + page.scrollTop - opened;
      const below =
        form.lastElementChild!.getBoundingClientRect().bottom - box.bottom;
      keys.style.setProperty(
        "--guided-room",
        `${Math.floor(page.clientHeight - above - below - 12)}px`,
      );
      if (arrived) return;
      arrived = true;
      const over = above + keys.offsetHeight + below + 12 - page.clientHeight;
      page.scrollTop = Math.max(0, over);
    };
    fit();
    const sizes = new ResizeObserver(fit);
    for (const element of [page, form, form.closest(".aui-paged")])
      if (element) sizes.observe(element);
    return () => sizes.disconnect();
  }, [group]);
}

export function GuidedChoice({
  question,
  choices,
  selected,
  visual,
  onPick,
  disabled,
  children,
}: GuidedChoiceProps) {
  const id = useId();
  const group = useRef<HTMLDivElement>(null);
  useRoomLeft(group);
  const roomy = useRoomy(group);
  const [hovered, setHovered] = useState(-1);
  const active =
    hovered < 0 ? choices.findIndex(({ id }) => id === selected) : hovered;
  const picture = pictureFor(choices, roomy);
  const highest = Math.max(...choices.map(({ rate }) => rate ?? 0));
  const board = picture === "keys" ? keysFor(choices) : undefined;
  return (
    <>
      {board && (
        <Keyboard
          anchor={group}
          active={active}
          disabled={disabled}
          {...board}
        />
      )}
      <section className="aomi-guided" data-kind={picture} aria-labelledby={id}>
        <h2
          id={id}
          className="aomi-guided-title"
          data-length={lengthOf(question, 64)}
        >
          {question}
        </h2>
        {children}
        <GuidedPicture visual={visual} question />
        <div
          ref={group}
          className="aomi-guided-options"
          data-wide={board?.keys[0]!.wide || undefined}
          style={{ "--guided-rows": choices.length } as CSSProperties}
          role="group"
          aria-labelledby={id}
        >
          {choices.map((choice, index) => {
            const { id: key, label, description, rate } = choice;
            const place =
              board && keyPlace(board.keys[index]!.i, board.keys[index]!.j);
            return (
              <button
                key={key}
                type="button"
                disabled={disabled}
                className="aomi-guided-option"
                aria-pressed={
                  selected === undefined ? undefined : key === selected
                }
                style={
                  place &&
                  ({
                    "--guided-x": place.x,
                    "--guided-y": place.y,
                  } as CSSProperties)
                }
                onClick={() => onPick(key)}
                onPointerEnter={() => setHovered(index)}
                onPointerLeave={() => setHovered(-1)}
                onFocus={() => setHovered(index)}
                onBlur={() => setHovered(-1)}
              >
                {picture === "rates" && (
                  <Rings share={highest > 0 ? rate! / highest : 0} />
                )}
                <span className="aomi-guided-option-text">
                  <span className="aomi-guided-option-label">{label}</span>{" "}
                  {description && (
                    <span className="aomi-guided-option-note">
                      {description}
                    </span>
                  )}
                </span>{" "}
                {isRate(rate) && (
                  <span className="aomi-guided-option-rate">
                    {formatRate(rate)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>
    </>
  );
}
