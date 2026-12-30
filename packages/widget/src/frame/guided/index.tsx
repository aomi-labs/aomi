import {
  useContext,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { StageCanvas } from "./canvas";
import { Chrome, Pearl } from "./pearl";
import { GuidedPicture } from "./picture";
import type { GuidedVisual } from "./series";
import { drawingOf } from "./drawing";
import { Keyboard, keyPlace, PriceLine, type Key } from "./scene";
import { GuidedWait, type GuidedWaitProps } from "./working";

export { GuidedPicture, type GuidedPictureProps } from "./picture";
export { GuidedStage, type GuidedStageProps } from "./stage";
export {
  GuidedStories,
  type GuidedStoriesProps,
  type GuidedStory,
} from "./stories";
export type { GuidedScene } from "./canvas";
export type { GuidedVisual } from "./series";
export type { GuidedStep } from "./working";

export type GuidedOutcomeProps = {
  status: "found" | "partial" | "blocked" | "failed";
  headline: string;
  facts: readonly string[];
  /** What comes back for each 1 put in, such as 1.044. Drawn to scale as a
   * white rim around the pearl. Only used when the status is "found" and the
   * answer has no picture of its own. */
  returns?: number;
  /** The checked data behind the answer. It gets a picture beside the words. */
  visual?: GuidedVisual;
  /** Details and actions. This component adds none of its own. */
  children: ReactNode;
};

/** A long line from the agent steps down in size instead of filling the page. */
const lengthOf = (text: string) => (text.length > 64 ? "long" : undefined);

/** Facts that are whole sentences read as one paragraph. */
const isProse = (facts: readonly string[]) =>
  facts.every((fact) => /[.!?…]["”’)]?$/.test(fact.trim()));

/** A question keeps its own picture. Checked data joins it only when there is
 * something to draw. */
const QuestionPicture = ({ visual }: { visual?: GuidedVisual }) =>
  drawingOf(visual).name === "pearl" ? null : <GuidedPicture visual={visual} />;

export function GuidedOutcome({
  status,
  headline,
  facts,
  returns,
  visual,
  children,
}: GuidedOutcomeProps) {
  const staged = useContext(StageCanvas) !== undefined;
  const rim =
    status === "found" && returns !== undefined && returns > 1
      ? Math.sqrt(Math.min(returns, 4)) - 1
      : undefined;
  const id = useId();
  if (visual || staged)
    return (
      <section
        className="aomi-guided"
        data-layout="split"
        data-kind="outcome"
        data-status={status}
        aria-labelledby={id}
      >
        <div className="aomi-guided-split">
          <div className="aomi-guided-words">
            <h2
              id={id}
              className="aomi-guided-headline aomi-guided-in"
              data-length={
                headline.length > 90
                  ? "longer"
                  : headline.length > 60
                    ? "long"
                    : undefined
              }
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
          <GuidedPicture visual={visual} />
        </div>
      </section>
    );
  return (
    <section
      className="aomi-guided"
      data-kind="outcome"
      data-status={status}
      aria-labelledby={id}
    >
      <h2
        id={id}
        className="aomi-guided-title"
        data-length={lengthOf(headline)}
      >
        {headline}
      </h2>
      {/* The ring is what was asked. The pearl is how much of it was verified. */}
      <div
        className="aomi-guided-result"
        data-rim={rim === undefined ? undefined : true}
        style={{ "--guided-rim": rim } as CSSProperties}
        aria-hidden="true"
      >
        <Pearl />
      </div>
      {facts.length > 0 && (
        <ul
          className="aomi-guided-facts"
          data-count={Math.min(facts.length, 3)}
        >
          {facts.map((fact, index) => (
            <li key={index}>{fact}</li>
          ))}
        </ul>
      )}
      <div className="aomi-guided-body">{children}</div>
    </section>
  );
}

/** Which button the pointer or the keyboard is on. -1 for none. */
function useActive() {
  const [active, setActive] = useState(-1);
  const watch = (index: number) => ({
    onPointerEnter: () => setActive(index),
    onPointerLeave: () => setActive(-1),
    onFocus: () => setActive(index),
    onBlur: () => setActive(-1),
  });
  return [active, watch] as const;
}

export type GuidedChoiceOption = {
  id: string;
  label: string;
  description?: string;
  /** A percentage: 4.4 means 4.4%. */
  rate?: number;
  /** The chance of this answer, as a percentage. Two choices that both have
   * one, adding up to 100, become the two sides of a horizon. */
  odds?: number;
  /** Where the price goes if this happens. Only used with `history`. */
  leads?: "down" | "flat" | "up";
};

export type GuidedChoiceProps = {
  question: string;
  choices: readonly GuidedChoiceOption[];
  /** Real past prices, oldest first. Turns the page into a price line. */
  history?: readonly number[];
  /** The answer already picked, when the page is part of a longer form. */
  selected?: string;
  /** The checked data that came with the question. */
  visual?: GuidedVisual;
  onPick: (id: string) => void;
  disabled: boolean;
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

type Picture = "rates" | "horizon" | "price" | "keys" | "list";

/** The data that came with the choices decides the picture. Nothing is guessed
 * from the words. */
function pictureFor(
  choices: readonly GuidedChoiceOption[],
  history?: readonly number[],
): Picture {
  const few = choices.length > 1 && choices.length < 5;
  if (few && choices.every(({ rate }) => isRate(rate) && rate >= 0))
    return "rates";
  if (
    choices.length === 2 &&
    choices.every(
      ({ odds, label }) => isRate(odds) && odds >= 0 && label.length < 15,
    ) &&
    Math.abs(choices[0]!.odds! + choices[1]!.odds! - 100) < 1.5
  )
    return "horizon";
  if (
    choices.length > 1 &&
    choices.length < 4 &&
    history &&
    history.length > 1 &&
    history.every(Number.isFinite)
  )
    return "price";
  const fits = choices.every(({ label, description = "" }) =>
    description
      ? label.length < 31 && description.length < 45
      : label.length < 53,
  );
  return choices.length > 0 && choices.length < 5 && fits ? "keys" : "list";
}

/** Short answers sit around the pearl. Longer ones get a long key each. */
function keysFor(choices: readonly GuidedChoiceOption[]) {
  const short =
    choices.length > 1 &&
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
  const last = keys[keys.length - 1]!;
  return { gap: { i: last.i + 2, j: last.j }, keys };
}

/** The height that leaves `share` of a circle above it. */
function horizonFor(share: number) {
  const above = (h: number) =>
    (Math.acos(h) - h * Math.sqrt(1 - h * h)) / Math.PI;
  let low = -0.45;
  let high = 0.45;
  for (let i = 0; i < 24; i++) {
    const h = (low + high) / 2;
    if (above(h) > share) low = h;
    else high = h;
  }
  return (low + high) / 2;
}

export function GuidedChoice({
  question,
  choices,
  history,
  selected,
  visual,
  onPick,
  disabled,
}: GuidedChoiceProps) {
  const id = useId();
  const sky = useRef<HTMLDivElement>(null);
  const group = useRef<HTMLDivElement>(null);
  const [hovered, watch] = useActive();
  const active =
    hovered < 0 ? choices.findIndex(({ id }) => id === selected) : hovered;
  const picture = pictureFor(choices, history);
  const highest = Math.max(...choices.map(({ rate }) => rate ?? 0));
  const board = picture === "keys" ? keysFor(choices) : undefined;
  const horizon =
    picture === "horizon" ? horizonFor(choices[0]!.odds! / 100) : undefined;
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
      {picture === "price" && (
        <PriceLine
          anchor={sky}
          active={active}
          history={history!}
          leads={choices.map(({ leads }) => leads)}
        />
      )}
      <section className="aomi-guided" data-kind={picture} aria-labelledby={id}>
        <h2
          id={id}
          className="aomi-guided-title"
          data-length={lengthOf(question)}
        >
          {question}
        </h2>
        <QuestionPicture visual={visual} />
        {picture === "price" && (
          <div ref={sky} className="aomi-guided-sky" aria-hidden="true" />
        )}
        <div
          ref={group}
          className="aomi-guided-options"
          data-wide={board?.keys[0]!.wide || undefined}
          style={
            {
              "--guided-rows": choices.length,
              "--guided-horizon":
                horizon === undefined ? undefined : `${50 - 50 * horizon}%`,
            } as CSSProperties
          }
          role="group"
          aria-labelledby={id}
        >
          {horizon !== undefined && <Chrome horizon={horizon} />}
          {choices.map((choice, index) => {
            const { id: key, label, description, rate, odds } = choice;
            const place =
              board && keyPlace(board.keys[index]!.i, board.keys[index]!.j);
            const figure = isRate(rate)
              ? rate
              : isRate(odds)
                ? odds
                : undefined;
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
                {...watch(index)}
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
                {figure !== undefined && (
                  <span className="aomi-guided-option-rate">
                    {formatRate(figure)}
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

export type GuidedWorkingProps = { source?: string } & GuidedWaitProps;

/** Steps and a stage bring the page with the winding thread. Without either it
 * is one line under a ball. */
export function GuidedWorking({ source, ...wait }: GuidedWorkingProps) {
  const staged = useContext(StageCanvas) !== undefined;
  if (staged || Object.values(wait).some((value) => value !== undefined))
    return <GuidedWait source={source} {...wait} />;
  return (
    <section className="aomi-guided" data-kind="working">
      <div className="aomi-guided-working" aria-hidden="true">
        <span />
        <span />
        <span />
        <Chrome horizon={0.12} />
      </div>
      <p className="aomi-guided-title" role="status">
        {source ? `Checking ${source}` : "Looking it up"}
      </p>
    </section>
  );
}

export type GuidedAmountProps = {
  question: string;
  value: string;
  unit: string;
  min: string;
  max: string;
  decimals: number;
  /** Amounts offered as one-tap buttons under the pearl. */
  presets?: readonly string[];
  /** The checked data that came with the question. */
  visual?: GuidedVisual;
  onChange: (value: string) => void;
  disabled: boolean;
};

const SMALLEST = 0.36;
const unitShare = (x: number) => Math.max(0, Math.min(1, x));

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
  const {
    question,
    value,
    unit,
    min,
    max,
    presets,
    visual,
    onChange,
    disabled,
  } = props;
  const id = useId();
  const area = useRef<HTMLDivElement>(null);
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
    usable && known ? Math.sqrt(unitShare((amount - low) / (high - low))) : 0;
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
    let next = unitShare(share + step);
    while (amountAt(next, props) === value && next > 0 && next < 1)
      next = unitShare(next + step);
    change(next);
  };

  return (
    <section className="aomi-guided" data-kind="amount" aria-labelledby={id}>
      <h2
        id={id}
        className="aomi-guided-title"
        data-length={lengthOf(question)}
      >
        {question}
      </h2>
      <QuestionPicture visual={visual} />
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
            change(unitShare(drag.current.share + moved / (1 - SMALLEST)));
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
      {presets && presets.length > 0 && (
        <div className="aomi-guided-presets" role="group" aria-labelledby={id}>
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={locked}
              aria-pressed={known && Number(preset) === amount}
              onClick={() => onChange(preset)}
            >
              {preset}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
