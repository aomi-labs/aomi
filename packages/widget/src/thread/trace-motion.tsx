"use client";

// Trace rows use a coordinated 200/340/420ms sequence.
import { type FC, type ReactNode, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/cn";
import { CaretDownIcon, CheckIcon } from "@/icons/ui-icons";
import { EASE, still, useIsomorphicLayoutEffect } from "@/ui/aomi/motion";

export const move = (
  el: Element,
  frames: Keyframe[] | PropertyIndexedKeyframes,
  duration: number,
  options: KeyframeAnimationOptions = {},
): Animation | null =>
  still() ? null : el.animate(frames, { duration, easing: EASE, ...options });

/** The old line rolls up and out while the new one rolls in under it. */
export const Swap: FC<{
  id: string;
  /** What it says, when that can change on the same line. */
  words?: string;
  className?: string;
  children: ReactNode;
}> = ({ id, words, className, children }) => {
  const box = useRef<HTMLSpanElement>(null);
  const body = useRef<HTMLSpanElement>(null);
  const last = useRef<{ id: string; html: string } | null>(null);
  useIsomorphicLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const reduced = still();
    const before = last.current;
    if (before && before.id !== id && box.current && !reduced) {
      const ghost = document.createElement("span");
      ghost.className =
        "pointer-events-none absolute left-0 top-0 max-w-full truncate";
      ghost.setAttribute("aria-hidden", "true");
      ghost.innerHTML = before.html;
      box.current.append(ghost);
      const out = move(
        ghost,
        [
          { opacity: 1, translate: "0 0" },
          { opacity: 0.6, offset: 0.7 },
          { opacity: 0, translate: "0 -110%" },
        ],
        420,
        { fill: "forwards" },
      );
      if (out) out.onfinish = () => ghost.remove();
      else ghost.remove();
      move(el, [{ translate: "0 100%" }, { translate: "0 0" }], 420);
    }
    last.current = { id, html: reduced ? "" : el.innerHTML };
  }, [id, words]);
  return (
    <span
      ref={box}
      className={cn("relative block min-w-0 overflow-clip", className)}
    >
      <span ref={body} className="block truncate">
        {children}
      </span>
    </span>
  );
};

/**
 * Children marked `data-flip` slide to their new place instead of jumping.
 * It notices a change in the commit (the marked children or their text) but
 * measures in the next frame, before that frame is painted: a read inside
 * React's commit would force a layout of the whole page there, on top of the
 * one the browser does for the frame anyway.
 */
export function useFlip<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const lefts = useRef(new Map<string, number>());
  const shape = useRef<string | null>(null);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useIsomorphicLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const next = [...root.querySelectorAll<HTMLElement>("[data-flip]")]
      .map((el) => `${el.dataset.flip}\u0001${el.textContent}`)
      .join("\u0000");
    if (next === shape.current) return;
    // A line's first positions: nothing slides on arrival.
    const first = shape.current === null;
    shape.current = next;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const items = [...root.querySelectorAll<HTMLElement>("[data-flip]")];
      if (first) {
        lefts.current = new Map(
          items.map((el) => [el.dataset.flip!, el.offsetLeft]),
        );
        return;
      }
      const origin = root.getBoundingClientRect().left;
      const placed = new Map<string, number>();
      items.forEach((el) => {
        const key = el.dataset.flip!;
        const left = el.getBoundingClientRect().left - origin;
        const before = lefts.current.get(key);
        placed.set(key, el.offsetLeft);
        if (before !== undefined && Math.abs(before - el.offsetLeft) > 0.5)
          move(
            el,
            [
              { translate: `${before - el.offsetLeft}px 0` },
              { translate: "0 0" },
            ],
            320,
          );
        else if (before === undefined && lefts.current.size > 0 && left >= 0)
          move(el, [{ opacity: 0 }, { opacity: 1 }], 280);
      });
      lefts.current = placed;
    });
  });
  return ref;
}

/** Was live a moment ago and has finished since, as this same step. */
export function useJustDone(id: string, live: boolean): boolean {
  const seen = useRef<string>(undefined);
  if (live) seen.current = id;
  return !live && seen.current === id;
}

/** A finished step's tick, then its icon again. */
export const StepIcon: FC<{ done: boolean; children: ReactNode }> = ({
  done,
  children,
}) => (
  <span className="relative flex size-4 shrink-0 items-center justify-center">
    <span className={cn("flex", done && "aui-step-ticked")}>{children}</span>
    {done && (
      <CheckIcon aria-hidden className="aui-step-tick absolute size-3.5" />
    )}
  </span>
);

/**
 * What a list opens to comes in line after line. With `peel` it leaves the
 * same way, from the bottom up.
 */
export function useCascade<T extends HTMLElement>(
  open: boolean,
  { peel = false, live = false }: { peel?: boolean; live?: boolean } = {},
) {
  const ref = useRef<T>(null);
  const was = useRef(open);
  const running = useRef<(Animation | null)[]>([]);
  useIsomorphicLayoutEffect(() => {
    const box = ref.current;
    if (!box || was.current === open) return;
    was.current = open;
    running.current.forEach((animation) => animation?.cancel());
    running.current = [];
    if (!open && !peel) return;
    const lines = [...box.children];
    // A live list opens at its end.
    const first = live ? Math.max(0, lines.length - 5) : 0;
    running.current = lines.map((line, index) =>
      open
        ? move(line, [{ opacity: 0, translate: "0 -8px" }, {}], 340, {
            delay: Math.min(8, Math.max(0, index - first)) * 45,
            fill: "backwards",
          })
        : move(line, [{}, { opacity: 0, translate: "0 -6px" }], 300, {
            delay: Math.min(6, lines.length - 1 - index) * 22,
            fill: "forwards",
          }),
    );
  }, [open]);
  return ref;
}

/** A row that opens its own space when it arrives in an open list. */
export const Grow: FC<{ animate: boolean; children: ReactNode }> = ({
  animate,
  children,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(animate);
  useIsomorphicLayoutEffect(() => {
    const el = ref.current;
    if (!el || !first.current || still()) return;
    first.current = false;
    const height = `${el.offsetHeight}px`;
    el.style.overflow = "hidden";
    const anim = move(
      el,
      [
        { height: "0px", opacity: 0 },
        { height, opacity: 1 },
      ],
      420,
    );
    if (el.firstElementChild)
      move(
        el.firstElementChild,
        [{ translate: "0 100%" }, { translate: "0 0" }],
        420,
      );
    const done = () => {
      el.style.overflow = "";
    };
    if (anim) anim.onfinish = anim.oncancel = done;
    else done();
  }, []);
  return (
    <div ref={ref} className="aui-trace-row">
      {children}
    </div>
  );
};

/** Fades its content in once, on arrival. */
export const Arrive: FC<{
  animate: boolean;
  className?: string;
  children: ReactNode;
}> = ({ animate, className, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(animate);
  useIsomorphicLayoutEffect(() => {
    if (ref.current && first.current)
      move(
        ref.current,
        [
          { opacity: 0, translate: "0 6px" },
          { opacity: 1, translate: "0 0" },
        ],
        360,
      );
    first.current = false;
  }, []);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
};

/**
 * An opened list scrolls under soft edges. Workflow sheets use one flat list.
 * While working it follows the newest step until the reader scrolls up; a
 * finished list opens at its first step.
 */
export const StepWindow: FC<{
  open: boolean;
  live: boolean;
  count: number;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  stepCount?: number;
  flat?: boolean;
  children: ReactNode;
}> = ({
  open,
  live,
  count,
  expanded,
  onExpandedChange,
  stepCount = count,
  flat,
  children,
}) => {
  const viewport = useRef<HTMLDivElement>(null);
  const body = useCascade<HTMLDivElement>(open, { live });
  const top = useRef<HTMLSpanElement>(null);
  const bottom = useRef<HTMLSpanElement>(null);
  const follow = useRef(live);
  const frame = useRef(0);
  const [cap, setCap] = useState<number | null>(null);
  const capped = cap !== null && !expanded;

  const edges = () => {
    const el = viewport.current;
    if (!el || !top.current || !bottom.current) return;
    const below = el.scrollHeight - el.clientHeight - el.scrollTop;
    top.current.style.opacity = String(Math.min(1, el.scrollTop / 28));
    bottom.current.style.opacity = String(Math.min(1, Math.max(0, below) / 28));
  };
  const chase = () => {
    cancelAnimationFrame(frame.current);
    const step = () => {
      const el = viewport.current;
      if (!el || !follow.current) return;
      const left = el.scrollHeight - el.clientHeight - el.scrollTop;
      if (left <= 0) return edges();
      el.scrollTop += still() ? left : Math.max(1, left * 0.16);
      edges();
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };
  const read = () => {
    const el = viewport.current;
    if (!el) return;
    requestAnimationFrame(() => {
      follow.current = el.scrollHeight - el.clientHeight - el.scrollTop <= 8;
    });
  };

  useEffect(() => {
    const el = body.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const rows = [
        ...el.querySelectorAll<HTMLElement>(":scope > .aui-trace-row"),
      ];
      const heights = rows.map((row) => row.scrollHeight);
      const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
      const limit = flat ? 4 : 5;
      const next =
        Math.round(Math.min(flat ? 276 : 320, sum(heights.slice(-limit)))) + 14;
      setCap(
        rows.length > limit && sum(heights) + 18 - next > 24 ? next : null,
      );
      if (live && follow.current) chase();
      edges();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, [live, count, flat]);

  useIsomorphicLayoutEffect(() => {
    const el = viewport.current;
    if (!el || !open) return;
    follow.current = live;
    el.scrollTop = live ? el.scrollHeight : 0;
    edges();
  }, [open]);

  const was = useRef(expanded);
  useIsomorphicLayoutEffect(() => {
    const el = viewport.current;
    if (!el || was.current === expanded || cap === null) return;
    was.current = expanded;
    const full = `${el.scrollHeight}px`;
    move(
      el,
      [
        { maxHeight: expanded ? `${cap}px` : full },
        { maxHeight: expanded ? full : `${cap}px` },
      ],
      380,
    );
    edges();
  }, [expanded, cap]);

  return (
    <>
      <div className="relative">
        <div
          ref={viewport}
          onScroll={edges}
          onWheel={read}
          onTouchMove={read}
          onKeyUp={read}
          tabIndex={capped && open ? 0 : undefined}
          role={capped ? "group" : undefined}
          aria-label={capped ? "Steps" : undefined}
          className={cn(
            "aui-working-trace-scroll rounded-control",
            capped ? "overflow-y-auto" : "overflow-hidden",
          )}
          style={{ maxHeight: capped ? cap : undefined }}
        >
          <div
            ref={body}
            className={cn(
              "py-1",
              !flat && "border-aomi-border ml-[7.5px] border-l pl-[17.5px]",
            )}
          >
            {children}
          </div>
        </div>
        <span
          ref={top}
          aria-hidden
          className={cn(
            "aui-working-trace-edge-fade-top pointer-events-none absolute inset-x-0 top-0 z-1 h-[52px]",
            !capped && "hidden",
          )}
          style={{ opacity: 0 }}
        />
        <span
          ref={bottom}
          aria-hidden
          className={cn(
            "aui-working-trace-edge-fade-bottom pointer-events-none absolute inset-x-0 bottom-0 z-1 h-[52px]",
            !capped && "hidden",
          )}
          style={{ opacity: 0 }}
        />
      </div>
      {cap !== null && (
        <button
          type="button"
          onClick={() => onExpandedChange(!expanded)}
          className={cn(
            "aui-working-trace-more text-aomi-muted hover:text-aomi-fg rounded-control type-control flex min-h-7 items-center gap-2.5 transition-colors",
            !flat && "ml-[26px]",
          )}
        >
          <CaretDownIcon
            className={cn(
              "duration-slow mx-0.5 size-3 opacity-75 transition-[rotate]",
              expanded && "rotate-180",
            )}
          />
          {expanded ? "Show fewer" : `Show all ${stepCount} steps`}
        </button>
      )}
    </>
  );
};
