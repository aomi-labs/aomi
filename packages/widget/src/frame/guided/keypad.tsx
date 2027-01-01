import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ArrowLeftIcon } from "@/icons/ui-icons";
import { useLayer, type Layer } from "./canvas";
import { PAD, type PadKey } from "./pad";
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

/** Two rows, as on the keyboard. The point takes half of the delete key's room
 * when whole numbers are not enough: for a small limit, or one that is not
 * whole itself. */
function keysFor({ min, max, decimals }: GuidedKeypadProps) {
  const point =
    decimals > 0 &&
    (Number(max) < 100 || [min, max].some((text) => Number(text) % 1 !== 0));
  const row = (names: readonly string[], row: 0 | 1) => {
    let x = -PAD / 2;
    return names.map((name, n) => {
      const units = n === names.length - 1 ? PAD - n : 1;
      const key = { name, x, row, units, coral: name === ENTER };
      x += units;
      return key;
    });
  };
  return [
    ...row([..."12345", ...(point ? ["."] : []), BACK], 1),
    ...row([..."67890", ENTER], 0),
  ] satisfies (PadKey & { name: string })[];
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

/** The pearl hangs in the sky, right of the amount. */
const pearl: Layer = {
  kind: "picture",
  rest: ({ width, height, time }, room) => ({
    x: room.x + room.width / 2 + width * 0.3,
    y: room.y - height * 0.04 + Math.sin(time * 0.8) * 4,
    r: height * 0.034,
    turn: 0,
  }),
  draw() {},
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
  const keys = keysFor(props);
  const [held, setHeld] = useState<string>();
  useLayer(group, pearl);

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
      <Keyboard
        anchor={group}
        active={keys.findIndex(({ name }) => name === held)}
        disabled={disabled}
        keys={[]}
        gap={{ i: 0, j: 0 }}
        pad={keys}
      />
      <section
        className="aomi-guided"
        data-kind="keypad"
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
        <p role={problem ? "alert" : undefined}>
          {problem ?? hint ?? `Type an amount, up to ${max} ${unit}`}
        </p>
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
          {keys.map(({ name }) => (
            <button
              key={name}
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
