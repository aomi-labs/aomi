import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { ArrowLeftIcon } from "@/icons/ui-icons";
import { useLayer, type Layer } from "./canvas";
import { isShort, type PadKey } from "./pad";
import { Keyboard } from "./scene";
import { lengthOf } from "./stories";

type GuidedKeypadProps = {
  question: string;
  /** What is typed so far, also when it is not a valid amount yet. */
  value: string;
  unit: string;
  min: string;
  max: string;
  decimals: number;
  /** Why the amount cannot be sent. */
  problem?: string;
  /** The question's own line. The limit stands there without one. */
  hint?: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  canSubmit: boolean;
  disabled: boolean;
  /** What the submit key says. */
  submit: string;
  children?: ReactNode;
};

const BACK = "Backspace";
const ENTER = "Enter";

/** Two rows across a wide page, or a phone's four and a last one on a tall
 * page. A page that is too low for the drawing has two rows of plain keys. */
type Shape = "wide" | "tall" | "plain";

function useShape(group: RefObject<HTMLElement | null>) {
  const [shape, setShape] = useState<Shape>("plain");
  useLayoutEffect(() => {
    const page = group.current!.closest(".aomi-guided-page");
    if (!page || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = page;
      // The width is where stage.css puts two things beside each other.
      if (width >= 1040 && height >= 560) setShape("wide");
      else setShape(width < 1040 && height >= 620 ? "tall" : "plain");
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(page);
    return () => resized.disconnect();
  }, [group]);
  return shape;
}

type NamedKey = PadKey & { name: string };

/** There is a point when whole numbers are not enough: for a small limit, or
 * one that is not whole itself. In two rows it takes half of the delete key's
 * room, and on a phone its place stays empty without it. */
function keysFor(
  shape: Shape,
  { min, max, decimals }: GuidedKeypadProps,
): NamedKey[] {
  const row = (
    row: number,
    keys: readonly (readonly [string, number?])[],
    from = -keys.reduce((all, [, units = 1]) => all + units, 0) / 2,
  ) => {
    let x = from;
    return keys.map(([name, units = 1]) => {
      const key = { name, x, row, units, coral: name === ENTER };
      x += units;
      return key;
    });
  };
  const digits = (text: string) => [...text].map((name) => [name] as const);
  const point =
    decimals > 0 &&
    (Number(max) < 100 || [min, max].some((text) => Number(text) % 1 !== 0));
  if (shape === "tall")
    return [
      ...row(4, digits("123")),
      ...row(3, digits("456")),
      ...row(2, digits("789")),
      ...(point ? row(1, [["."]], -1.5) : []),
      ...row(1, [["0"], [BACK]], -0.5),
      ...row(0, [[ENTER, 3]]),
    ];
  return [
    ...row(1, [
      ...digits("12345"),
      ...(point ? ([["."], [BACK]] as const) : ([[BACK, 2]] as const)),
    ]),
    ...row(0, [...digits("67890"), [ENTER, 2]]),
  ];
}

/** The draft after one more key. A draft that is already too large or too
 * fine takes no more digits. */
function typed(
  value: string,
  name: string,
  { max, decimals }: GuidedKeypadProps,
) {
  if (name === BACK) return value.slice(0, -1);
  if (name === ".") {
    if (!decimals || value.includes(".")) return value;
    return (value || "0") + ".";
  }
  const fine = value.split(".")[1]?.length ?? 0;
  if (Number(value) > Number(max) || fine > decimals) return value;
  return value === "0" ? name : value + name;
}

/** The pearl hangs in the sky, right of the amount or under it. */
const pearlAt = (x: number, y: number, r: number): Layer => ({
  kind: "picture",
  rest: ({ width, height, time }, room) => ({
    x: room.x + room.width / 2 + width * x,
    y:
      room.y +
      height * (isShort(height, room) ? Math.min(y, 0.015) : y) +
      Math.sin(time * 0.8) * 4,
    r: height * r,
    turn: 0,
  }),
  draw() {},
});
const pearls = {
  wide: pearlAt(0.3, -0.04, 0.034),
  tall: pearlAt(0.43, 0.045, 0.022),
  plain: pearlAt(0, 0, 0),
};

const inField = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  Boolean(
    target.closest(
      "input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=dialog]",
    ),
  );

/** An amount typed on the keyboard of the guided page. The keys on screen and
 * the computer's own do the same. */
export function GuidedKeypad(props: GuidedKeypadProps) {
  const { question, value, unit, max } = props;
  const { problem, hint, disabled, canSubmit } = props;
  const id = useId();
  const group = useRef<HTMLDivElement>(null);
  const shape = useShape(group);
  const keys = keysFor(shape, props);
  const [held, setHeld] = useState<string>();
  useLayer(group, pearls[shape]);

  const press = (name: string) => {
    if (disabled) return;
    if (name !== ENTER) return props.onChange(typed(value, name, props));
    if (canSubmit) props.onSubmit();
  };
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const { key, target } = event;
      if (event.defaultPrevented || inField(target)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (!/^[\d.]$/.test(key) && key !== BACK && key !== ENTER) return;
      // A control with focus keeps its own Enter.
      if (key === ENTER && (target as Element).closest?.("button, a, summary"))
        return;
      event.preventDefault();
      if (key === ENTER && (event.repeat || !canSubmit)) return;
      setHeld(key);
      press(key);
    };
    const release = () => setHeld(undefined);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", release);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", release);
    };
  });
  // The message box keeps the cursor after a message is sent. With nothing
  // written in it, typing belongs to the amount.
  useEffect(() => {
    const at = document.activeElement;
    const idle =
      !at ||
      at === document.body ||
      (at.matches("[contenteditable], textarea") &&
        !(at.textContent || (at as HTMLTextAreaElement).value)?.trim());
    if (idle) group.current!.focus({ preventScroll: true });
  }, []);

  const label = value ? `${value} ${unit}` : `0 ${unit}`;
  return (
    <>
      {shape !== "plain" && (
        <Keyboard
          anchor={group}
          active={keys.findIndex(({ name }) => name === held)}
          disabled={disabled}
          keys={[]}
          gap={{ i: 0, j: 0 }}
          pad={{
            keys,
            columns: shape === "tall" ? 3 : 7,
            slope: shape === "tall",
          }}
        />
      )}
      <section
        className="aomi-guided"
        data-kind="keypad"
        data-shape={shape}
        aria-labelledby={id}
        style={{ "--guided-chars": label.length } as CSSProperties}
      >
        <h2
          id={id}
          className="aomi-guided-title"
          data-length={lengthOf(question, 64)}
        >
          {question}
        </h2>
        <p
          className="aomi-guided-typed"
          data-empty={!value || undefined}
          aria-live="polite"
          aria-atomic="true"
        >
          <span aria-hidden="true">{label}</span>
          <span className="sr-only">{value ? label : "No amount yet"}</span>
        </p>
        {/* Both lines keep their room, so the keys never move while typing. */}
        <div className="aomi-guided-hint">
          <p data-hidden={Boolean(problem)}>
            {hint ?? `Type an amount, up to ${max} ${unit}`}
          </p>
          {problem && <p role="alert">{problem}</p>}
        </div>
        {props.children}
        <div
          ref={group}
          className="aomi-guided-pad"
          role="group"
          aria-labelledby={id}
          tabIndex={-1}
          // A click leaves the focus on the pad, so Enter sends the amount and
          // does not press the same key again.
          onMouseDown={(event) => {
            event.preventDefault();
            event.currentTarget.focus({ preventScroll: true });
          }}
        >
          {keys.map(({ name, units }) => (
            <button
              key={name}
              style={{ "--guided-units": units } as CSSProperties}
              type="button"
              data-key={name}
              aria-label={
                name === BACK ? "Delete" : name === "." ? "Point" : undefined
              }
              disabled={disabled || (name === ENTER && !canSubmit)}
              onPointerDown={() => setHeld(name)}
              onPointerUp={() => setHeld(undefined)}
              onPointerLeave={() => setHeld(undefined)}
              onPointerCancel={() => setHeld(undefined)}
              onClick={() => press(name)}
            >
              <span>
                {name === BACK ? (
                  <ArrowLeftIcon />
                ) : name === ENTER ? (
                  props.submit
                ) : (
                  name
                )}
              </span>
            </button>
          ))}
        </div>
      </section>
    </>
  );
}
