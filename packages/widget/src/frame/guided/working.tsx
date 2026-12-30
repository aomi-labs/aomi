import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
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
      settled: 0,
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
  const trail = useTrail(props.steps, props.startedAt);
  trail.beside = () => room.current?.previousElementSibling;
  useLayer(room, waitingTrail(trail));
  return <div ref={room} className="aomi-guided-room" aria-hidden="true" />;
}

/** Beside the pearl, a long trace scrolls in the space between the question and
 * the message box, and follows new steps until the reader moves it. */
function useTraceRoom(words: RefObject<HTMLDivElement | null>, live: boolean) {
  const working = useRef(live);
  working.current = live;
  useEffect(() => {
    const box = words.current!;
    const page = box.closest<HTMLElement>(".aui-thread-viewport");
    if (!page || typeof ResizeObserver === "undefined") return;
    // A question that Aomi asks stands under the trace.
    const slot = page.querySelector<HTMLElement>(".aui-question-slot");
    let body: Element | null = null;
    let list: HTMLElement | null = null;
    let last = 0;
    let follow = true;
    const edges = () => {
      if (!list) return;
      const { scrollTop, scrollHeight, clientHeight } = list;
      const left = scrollHeight - clientHeight - scrollTop;
      if (left < 4) follow = true;
      else if (scrollTop < last) follow = false;
      last = scrollTop;
      list.toggleAttribute("data-above", scrollTop > 4);
      list.toggleAttribute("data-below", left > 4);
    };
    const fit = () => {
      // The list comes with the first step.
      const now = box.querySelector(".aui-working-trace-body");
      if (now !== body) {
        list?.removeEventListener("scroll", edges);
        body = now;
        list = now?.parentElement ?? null;
        list?.addEventListener("scroll", edges, { passive: true });
        if (now) sizes.observe(now);
      }
      const top =
        box.getBoundingClientRect().top -
        page.getBoundingClientRect().top +
        page.scrollTop;
      box.style.setProperty(
        "--guided-trace-room",
        `${page.clientHeight - top - (slot?.offsetHeight ?? 0)}px`,
      );
      if (list && follow && working.current) list.scrollTop = list.scrollHeight;
      edges();
    };
    // Opening a step is reading: what was pressed stays where it is.
    const read = (event: Event) => {
      if ((event.target as Element).closest("button[aria-expanded]"))
        follow = false;
    };
    const sizes = new ResizeObserver(fit);
    for (const element of [page, box, slot, box.closest(".aui-exchange")])
      if (element) sizes.observe(element);
    box.addEventListener("click", read, true);
    return () => {
      sizes.disconnect();
      list?.removeEventListener("scroll", edges);
      box.removeEventListener("click", read, true);
    };
  }, [words]);
}

/** The trace of an answer, in the words column. While Aomi works, the track
 * runs beside it. Only the track and Stop leave when the work ends, so the
 * trace stays the same element from the wait to the result. */
export function GuidedWorking({
  live,
  steps,
  startedAt,
  stopping = false,
  onStop,
  children,
}: {
  live: boolean;
  steps: readonly GuidedStep[];
  /** When the question went out, in milliseconds since 1970. */
  startedAt?: number;
  stopping?: boolean;
  onStop?: () => void;
  children: ReactNode;
}) {
  const words = useRef<HTMLDivElement>(null);
  useTraceRoom(words, live);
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
        <div ref={words} className="aomi-guided-words aomi-guided-trace">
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
        {live && <Track steps={steps} startedAt={startedAt} />}
      </div>
    </section>
  );
}
