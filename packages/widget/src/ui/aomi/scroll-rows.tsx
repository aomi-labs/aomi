"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useIsomorphicLayoutEffect } from "./motion";

/** How much of the first row out of view still shows. */
const PEEK = 0.55;
/** The edges fade over this much, less near an end (px). */
const FADE = 32;

/**
 * A list that can get long keeps to a few rows and scrolls inside itself,
 * under soft edges. A list one row over stays whole. `rows` counts the
 * content's own children, or a wrapped line of them; `max` is a height, for
 * content without rows.
 */
export function ScrollRows({
  rows,
  max = 320,
  label,
  className,
  bodyClassName,
  children,
}: {
  rows?: number;
  max?: number;
  /** What the list is, for a reader who gets to it by keyboard. */
  label: string;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [cap, setCap] = useState<number>();

  const edges = () => {
    const el = box.current;
    if (!el) return;
    const below = el.scrollHeight - el.clientHeight - el.scrollTop;
    el.style.setProperty("--fade-top", `${Math.min(FADE, el.scrollTop)}px`);
    el.style.setProperty(
      "--fade-end",
      `${Math.min(FADE, Math.max(0, below))}px`,
    );
  };

  useEffect(() => {
    const el = body.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      let limit = max;
      if (rows) {
        // Children on one line are one row.
        const lines: { top: number; end: number }[] = [];
        for (const item of el.children as Iterable<HTMLElement>) {
          const top = item.offsetTop;
          const end = top + item.offsetHeight;
          const last = lines.at(-1);
          if (last && top < last.end) last.end = Math.max(last.end, end);
          else if (end > top) lines.push({ top, end });
        }
        const next = lines[rows];
        limit =
          next && lines.length > rows + 1
            ? Math.min(max, next.top + (next.end - next.top) * PEEK)
            : lines.length > rows
              ? el.offsetHeight
              : max;
      }
      setCap(el.offsetHeight - limit > 24 ? Math.round(limit) : undefined);
      edges();
    };
    // It also reports the first size, after the browser's own layout: a read
    // here would force one more, of the whole page.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [rows, max]);
  useIsomorphicLayoutEffect(() => {
    if (cap) edges();
  }, [cap]);

  return (
    <div
      ref={box}
      onScroll={edges}
      role={cap ? "region" : undefined}
      aria-label={cap ? label : undefined}
      tabIndex={cap ? 0 : undefined}
      data-capped={cap ? "" : undefined}
      style={{ maxHeight: cap }}
      className={cn(
        "focus-visible:ring-aomi-ring outline-none focus-visible:ring-2",
        cap && "aui-scroll-rows overflow-y-auto",
        className,
      )}
    >
      <div ref={body} className={cn("relative", bodyClassName)}>
        {children}
      </div>
    </div>
  );
}
