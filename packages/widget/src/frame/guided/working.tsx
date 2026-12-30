import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CheckIcon } from "@/icons/ui-icons";
import { AomiMark } from "@/ui/aomi-mark";
import { useLayer } from "./canvas";
import { waitingTrail, type Mark, type Trail } from "./trail";

export type GuidedStep = {
  id: string;
  label: string;
  state: "running" | "done" | "failed";
  /** What the step found, such as "−0.012%". */
  findings?: readonly string[];
};
export type GuidedWaitProps = {
  question?: string;
  steps?: readonly GuidedStep[];
  stopped?: boolean;
  slow?: boolean;
  /** When the question went out, in milliseconds since 1970. With it the page
   * shows how long it has been, and that stays right after a reload. */
  startedAt?: number;
  onStop?: () => void;
  onAnswerNow?: () => void;
};

const isFigure = (text: string) =>
  /^[−+$-]?[\d.]/.test(text) && text.length < 26;
const STATE = { running: "In progress", done: "Done", failed: "Failed" };

/** Steps seen finishing sit at the second they finished. Steps that were
 * already done when the page opened have no known second, so they are spread
 * over the thread that is there. */
function useTrail(
  steps: readonly GuidedStep[],
  startedAt: number | undefined,
  stopped: boolean,
) {
  const [opened] = useState(() => Date.now());
  const trail = useRef<Trail & { ends: Map<string, number>; lead: number }>(
    undefined,
  );
  const stoppedAt = useRef<number>(undefined);
  const elapsed = () =>
    Math.max(
      0,
      ((stoppedAt.current ?? Date.now()) - (startedAt ?? opened)) / 1000,
    );
  const over = steps.filter(({ state }) => state !== "running");
  if (!trail.current) {
    const known = elapsed();
    const seed = over.length ? Math.max(known, over.length * 3) : 0;
    trail.current = {
      seconds: elapsed,
      marks: [],
      tip: seed,
      grown: new Map(over.map(({ id }) => [id, 1])),
      ends: new Map(
        over.map(({ id }, i) => [id, (seed * (i + 1)) / (over.length + 1)]),
      ),
      lead: Math.max(0, seed - known),
    };
  }
  const now = trail.current;
  const marks = (): Mark[] =>
    over
      .map(({ id, state }) => {
        const at = now.ends.get(id) ?? elapsed() + now.lead;
        now.ends.set(id, at);
        return { id, at, failed: state === "failed" };
      })
      .sort((a, b) => a.at - b.at);
  useLayoutEffect(() => {
    stoppedAt.current = stopped ? (stoppedAt.current ?? Date.now()) : undefined;
    now.seconds = () => elapsed() + now.lead;
    now.marks = marks();
  });
  return now;
}

function Clock({ since, stopped }: { since: number; stopped: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (stopped) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [stopped]);
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  const minutes = Math.floor(seconds / 60);
  return (
    <span className="aomi-guided-figure" aria-hidden="true">
      {minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`}
    </span>
  );
}

export function GuidedWait({
  question,
  source,
  steps = [],
  stopped = false,
  slow = false,
  startedAt,
  onStop,
  onAnswerNow,
}: GuidedWaitProps & { source?: string }) {
  const id = useId();
  const room = useRef<HTMLDivElement>(null);
  useLayer(room, waitingTrail(useTrail(steps, startedAt, stopped)));
  const status = stopped
    ? "Stopped"
    : source
      ? `Checking ${source}`
      : question || steps.length
        ? "Working"
        : "Looking it up";
  return (
    <section
      className="aomi-guided"
      data-layout="split"
      data-kind="waiting"
      data-stopped={stopped || undefined}
      aria-labelledby={id}
    >
      <div className="aomi-guided-split">
        <div className="aomi-guided-words">
          {question && (
            <h2 className="aomi-guided-headline aomi-guided-in">{question}</h2>
          )}
          <p className="aomi-guided-status">
            <AomiMark className="aomi-guided-mark" />
            <b id={id} role="status">
              {status}
            </b>
            {startedAt !== undefined && (
              <Clock since={startedAt} stopped={stopped} />
            )}
          </p>
          <ol className="aomi-guided-steps" aria-live="polite">
            {steps.map(({ id, label, state, findings = [] }) => (
              <li key={id} data-state={state}>
                <i aria-hidden="true">{state === "done" && <CheckIcon />}</i>
                <b>{label}</b>
                <span className="sr-only">{STATE[state]}</span>
                {findings.map((finding, i) => (
                  <span
                    key={i}
                    className="aomi-guided-finding"
                    data-figure={isFigure(finding) || undefined}
                  >
                    {finding}
                  </span>
                ))}
              </li>
            ))}
          </ol>
          {slow && !stopped && (
            <p className="aomi-guided-slow aomi-guided-in" role="status">
              This is taking longer than usual.
            </p>
          )}
          {(onAnswerNow || onStop) && !stopped && (
            <div className="aomi-guided-next">
              {onAnswerNow && (
                <button
                  type="button"
                  className="aomi-guided-act"
                  onClick={onAnswerNow}
                >
                  Answer me now
                </button>
              )}
              {onStop && (
                <button
                  type="button"
                  className="aomi-guided-link"
                  onClick={onStop}
                >
                  Stop
                </button>
              )}
            </div>
          )}
        </div>
        <div ref={room} className="aomi-guided-room" aria-hidden="true" />
      </div>
    </section>
  );
}
