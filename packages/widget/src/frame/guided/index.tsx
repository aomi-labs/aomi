import {
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { StageCanvas } from "./canvas";
import { clamp, Pearl } from "./pearl";
import { GuidedPicture } from "./picture";
import { Keyboard, keyPlace, type Key } from "./scene";
import { lengthOf } from "./stories";
import type { GuidedVisual } from "./series";

export { GuidedKeypad } from "./keypad";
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

/** Whether the page has room for five choices, or for the amount keypad, with
 * text that is easy to read. The width is where stage.css puts the choices
 * beside the words. */
export function useRoomy(
  inside: RefObject<HTMLElement | null> | HTMLElement | null,
) {
  const [roomy, setRoomy] = useState(false);
  useLayoutEffect(() => {
    const element = inside && "current" in inside ? inside.current : inside;
    const page = element?.closest(".aomi-guided-page");
    if (!page || typeof ResizeObserver === "undefined") return;
    const measure = () =>
      setRoomy(page.clientWidth >= 1040 && page.clientHeight >= 700);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(page);
    return () => resized.disconnect();
  }, [inside]);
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
      // An open trace pushes the keys down. It does not make them smaller.
      const trace =
        form
          .closest(".aui-paged")
          ?.querySelector(".aui-working-trace-body")
          ?.parentElement?.getBoundingClientRect().height ?? 0;
      const above =
        box.top - page.getBoundingClientRect().top + page.scrollTop - trace;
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

type GuidedAmountProps = {
  question: string;
  value: string;
  unit: string;
  min: string;
  max: string;
  decimals: number;
  /** The checked data that came with the question. */
  visual?: GuidedVisual;
  onChange: (value: string) => void;
  disabled: boolean;
};

const SMALLEST = 0.36;

/** Three significant digits, never finer than the token allows. The limits
 * come back exactly as they were given. */
function amountAt(
  share: number,
  { min, max, decimals }: Pick<GuidedAmountProps, "min" | "max" | "decimals">,
): string {
  if (share <= 0) return min;
  if (share >= 1) return max;
  const low = Number(min);
  const amount = low + (Number(max) - low) * share * share;
  const digits = Math.min(
    Math.max(0, Math.trunc(decimals)),
    Math.max(0, 2 - Math.floor(Math.log10(amount))),
    100,
  );
  const text = Number(amount.toPrecision(3)).toFixed(digits);
  const trimmed = digits > 0 ? text.replace(/\.?0+$/, "") : text;
  if (Number(trimmed) <= low) return min;
  return Number(trimmed) >= Number(max) ? max : trimmed;
}

export function GuidedAmount(props: GuidedAmountProps) {
  const { question, value, unit, min, max, visual, onChange, disabled } = props;
  const id = useId();
  const area = useRef<HTMLDivElement>(null);
  useRoomLeft(area);
  const drag = useRef<{ from: number; share: number } | undefined>(undefined);
  const [dragging, setDragging] = useState(false);

  const low = Number(min);
  const high = Number(max);
  const usable =
    min.trim() !== "" &&
    max.trim() !== "" &&
    Number.isFinite(low) &&
    Number.isFinite(high) &&
    low >= 0 &&
    high > low;
  const amount = value.trim() === "" ? Number.NaN : Number(value);
  const known = Number.isFinite(amount);
  // The pearl's area follows the amount, so its width follows the square root.
  const share =
    usable && known ? Math.sqrt(clamp((amount - low) / (high - low))) : 0;
  const locked = disabled || !usable;
  const label = known ? `${value} ${unit}` : unit;

  const change = (next: number) => {
    const text = amountAt(next, props);
    if (text !== value) onChange(text);
  };
  const distance = (event: PointerEvent) => {
    const box = area.current!.getBoundingClientRect();
    return (
      Math.hypot(
        event.clientX - box.left - box.width / 2,
        event.clientY - box.top - box.height / 2,
      ) /
      (box.width / 2)
    );
  };
  const release = () => {
    drag.current = undefined;
    setDragging(false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (locked) return;
    const steps: Record<string, number> = {
      ArrowRight: 0.02,
      ArrowUp: 0.02,
      ArrowLeft: -0.02,
      ArrowDown: -0.02,
      PageUp: 0.1,
      PageDown: -0.1,
      Home: -1,
      End: 1,
    };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    // A small range can round one step back to the same amount. Keep going.
    let next = clamp(share + step);
    while (amountAt(next, props) === value && next > 0 && next < 1)
      next = clamp(next + step);
    change(next);
  };

  return (
    <section className="aomi-guided" data-kind="amount" aria-labelledby={id}>
      <h2
        id={id}
        className="aomi-guided-title"
        data-length={lengthOf(question, 64)}
      >
        {question}
      </h2>
      <GuidedPicture visual={visual} question />
      <div ref={area} className="aomi-guided-amount">
        <div
          role="slider"
          tabIndex={locked ? -1 : 0}
          aria-labelledby={id}
          aria-disabled={locked}
          aria-valuemin={usable ? low : 0}
          aria-valuemax={usable ? high : 0}
          aria-valuenow={
            usable && known ? Math.min(high, Math.max(low, amount)) : 0
          }
          aria-valuetext={known ? label : "No amount yet"}
          data-dragging={dragging || undefined}
          className="aomi-guided-amount-pearl"
          style={
            {
              "--guided-size": SMALLEST + (1 - SMALLEST) * share,
              "--guided-chars": Math.max(5, label.length),
            } as CSSProperties
          }
          onKeyDown={onKeyDown}
          onPointerDown={(event) => {
            if (locked || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { from: distance(event), share };
            setDragging(true);
          }}
          onPointerMove={(event) => {
            if (!drag.current || locked) return;
            const moved = distance(event) - drag.current.from;
            change(clamp(drag.current.share + moved / (1 - SMALLEST)));
          }}
          onPointerUp={release}
          onPointerCancel={release}
          onLostPointerCapture={release}
        >
          <Pearl />
          <span className="aomi-guided-amount-text" aria-hidden="true">
            {label}
          </span>
        </div>
      </div>
    </section>
  );
}
