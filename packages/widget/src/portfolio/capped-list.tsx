"use client";

import {
  Children,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import { focusRing } from "@/sidebar/activity/presentation";

/** How much of the first hidden row shows under a capped list. */
const PEEK = 28;

const useIsoLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * A list that shows `max` rows and a peek of the next, the rest scrolling
 * inside it, as the To sign well does: edge fades only where there is more,
 * and an always-present line under it that names what is out of view and
 * scrolls to it. At `max` rows or fewer it is a plain list.
 */
export function CappedList({
  children,
  max = 3,
  label,
  noun,
  className,
  rowsClassName,
  total,
  onMore,
}: {
  children: ReactNode;
  max?: number;
  /** The region's name ("Chains holding ETH"). */
  label: string;
  /** What "+2 more …" counts ("chains", "wallets"). */
  noun: string;
  /** The list's shell (a `ListGroup` card, or none). */
  className?: string;
  /** The rows' wrapper (dividers). */
  rowsClassName?: string;
  /** A long list draws only its first rows: every row it has, for the
   * counts. */
  total?: number;
  /** Scrolled near the last drawn row while `total` has more. */
  onMore?: () => void;
}) {
  const drawn = Children.count(children);
  const count = Math.max(total ?? drawn, drawn);
  const capped = count > max;
  const scroller = useRef<HTMLDivElement>(null);
  const [row, setRow] = useState(0);
  const [view, setView] = useState({ top: 0, bottom: 0 });
  const measure = () => {
    const el = scroller.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.clientHeight - el.scrollTop;
    setView({ top: el.scrollTop, bottom });
    // Before the row cap takes effect the whole list fits. Wait for a scroll.
    if (el.scrollTop > 0 && count > drawn && bottom < el.clientHeight)
      onMore?.();
  };
  // Rows are one height; the first one sets the cap.
  useIsoLayoutEffect(() => {
    const first = scroller.current?.firstElementChild?.firstElementChild;
    if (capped && first instanceof HTMLElement) setRow(first.offsetHeight);
  }, [capped]);
  useEffect(() => {
    if (capped) measure();
  }, [capped, row, drawn]);
  const rows = <div className={rowsClassName}>{children}</div>;
  if (!capped) return <div className={className}>{rows}</div>;
  const below = row ? Math.max(0, Math.ceil((view.bottom - 2) / row)) : 0;
  const more = row ? below + count - drawn : count - max;
  const scrollBy = (top: number) =>
    scroller.current?.scrollBy({
      top,
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  return (
    <div>
      <div className="relative">
        <div
          ref={scroller}
          role="region"
          // Scrollable, so it takes focus: arrow keys scroll it.
          tabIndex={0}
          aria-label={`${label}: ${count}, ${max} shown at a time`}
          onScroll={measure}
          style={row ? { maxHeight: max * row + PEEK } : undefined}
          className={cn(
            focusRing,
            className,
            "overflow-y-auto overscroll-contain [overflow-anchor:none]",
          )}
        >
          {rows}
        </div>
        <div
          aria-hidden="true"
          className={cn(
            "from-aomi-raised rounded-t-control duration-base pointer-events-none absolute inset-x-px top-px h-6 bg-gradient-to-b to-transparent transition-opacity motion-reduce:transition-none",
            view.top > 2 ? "opacity-100" : "opacity-0",
          )}
        />
        <div
          aria-hidden="true"
          className={cn(
            "from-aomi-raised rounded-b-control duration-base pointer-events-none absolute inset-x-px bottom-px h-10 bg-gradient-to-t to-transparent transition-opacity motion-reduce:transition-none",
            more ? "opacity-100" : "opacity-0",
          )}
        />
      </div>
      <button
        type="button"
        onClick={() =>
          more
            ? scrollBy(row || 40)
            : scrollBy(-(scroller.current?.scrollTop ?? 0))
        }
        className={cn(
          focusRing,
          "type-meta text-aomi-action-tonal-ink bg-aomi-action-tonal hover:bg-aomi-action-tonal-hover rounded-pill mt-2 flex items-center gap-2 px-3 py-1 transition-colors motion-reduce:transition-none",
        )}
      >
        <span aria-hidden="true">⋯</span>
        {more
          ? `+${more.toLocaleString("en-US")} more ${noun}`
          : `All ${count.toLocaleString("en-US")} shown · back to top`}
      </button>
    </div>
  );
}
