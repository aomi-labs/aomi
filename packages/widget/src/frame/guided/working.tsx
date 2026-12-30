import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useLayer } from "./canvas";
import { waitingTrail, type Mark, type Trail } from "./trail";

/** A step that is over. */
export type GuidedStep = Omit<Mark, "at">;

/** Steps seen finishing sit at the second they finished. Steps that were
 * already done when the page opened have no known second, so they are spread
 * over the thread that is there. */
function useTrail(steps: readonly GuidedStep[], startedAt?: number) {
  const [opened] = useState(() => Date.now());
  const trail = useRef<Trail & { ends: Map<string, number>; lead: number }>(
    undefined,
  );
  const elapsed = () =>
    Math.max(0, (Date.now() - (startedAt ?? opened)) / 1000);
  if (!trail.current) {
    const known = elapsed();
    const seed = steps.length ? Math.max(known, steps.length * 3) : 0;
    trail.current = {
      seconds: elapsed,
      marks: [],
      tip: seed,
      grown: new Map(steps.map(({ id }) => [id, 1])),
      ends: new Map(
        steps.map(({ id }, i) => [id, (seed * (i + 1)) / (steps.length + 1)]),
      ),
      lead: Math.max(0, seed - known),
    };
  }
  const now = trail.current;
  const marks = (): Mark[] =>
    steps
      .map(({ id, failed }) => {
        const at = now.ends.get(id) ?? elapsed() + now.lead;
        now.ends.set(id, at);
        return { id, at, failed };
      })
      .sort((a, b) => a.at - b.at);
  useLayoutEffect(() => {
    now.seconds = () => elapsed() + now.lead;
    now.marks = marks();
  });
  return now;
}

/** The thread and its pearls. It is only on the page while Aomi works. */
function Track(props: { steps: readonly GuidedStep[]; startedAt?: number }) {
  const room = useRef<HTMLDivElement>(null);
  useLayer(room, waitingTrail(useTrail(props.steps, props.startedAt)));
  return <div ref={room} className="aomi-guided-room" aria-hidden="true" />;
}

/** The trace of an answer, in the words column. While Aomi works, the track
 * runs beside it. Only the track and Stop leave when the work ends, so the
 * trace stays the same element from the wait to the result. */
export function GuidedWorking({
  live,
  alone = false,
  steps,
  startedAt,
  stopping = false,
  onStop,
  children,
}: {
  live: boolean;
  /** No answer follows, so the trace keeps the page it had. */
  alone?: boolean;
  steps: readonly GuidedStep[];
  /** When the question went out, in milliseconds since 1970. */
  startedAt?: number;
  stopping?: boolean;
  onStop?: () => void;
  children: ReactNode;
}) {
  return (
    <section
      className="aomi-guided"
      data-layout="split"
      data-kind={live ? "waiting" : "trace"}
      aria-label="How Aomi worked"
    >
      <p className="sr-only" role="status">
        {live && "Aomi is working"}
      </p>
      <div className="aomi-guided-split">
        <div className="aomi-guided-words aomi-guided-trace">
          {children}
          {live && onStop && (
            <button
              type="button"
              className="aomi-guided-link"
              disabled={stopping}
              onClick={onStop}
            >
              {stopping ? "Stopping" : "Stop"}
            </button>
          )}
        </div>
        {live ? (
          <Track steps={steps} startedAt={startedAt} />
        ) : (
          alone && <div className="aomi-guided-room" aria-hidden="true" />
        )}
      </div>
    </section>
  );
}
