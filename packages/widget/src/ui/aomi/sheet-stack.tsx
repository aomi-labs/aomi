"use client";

import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";
import { AomiSheet } from "./aomi-sheet";
import { DURATION, EASE } from "./motion";

type Snapshot = { depth: number; height: number };
const Stack = createContext<RefObject<Snapshot | null> | null>(null);

/** One Radix dialog owns focus and backdrop for the whole navigation path. */
export function SheetStack({
  depth,
  children,
  ...props
}: ComponentProps<typeof AomiSheet> & { depth?: number }) {
  const last = useRef<Snapshot | null>(null);
  return (
    <Stack.Provider value={last}>
      <AomiSheet {...props}>
        {depth === undefined ? (
          children
        ) : (
          <SheetPage depth={depth}>{children}</SheetPage>
        )}
      </AomiSheet>
    </Stack.Provider>
  );
}

/** Only animate a change of page. Input edits and live updates stay in place.
 * `data-page-focus` marks the control that takes focus on the new page. */
export function SheetPage({
  depth,
  children,
}: {
  depth: number;
  children: ReactNode;
}) {
  const last = useContext(Stack);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const page = ref.current;
    if (!page || !last) return;
    const before = last.current;
    const next = { depth, height: page.offsetHeight };
    last.current = next;
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            next.height = page.offsetHeight;
          });
    observer?.observe(page);
    const animations: Animation[] = [];
    if (before && before.depth !== depth) {
      (page.querySelector<HTMLElement>("[data-page-focus]") ?? page).focus({
        preventScroll: true,
      });
      if (
        page.animate &&
        !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
      ) {
        const transition = {
          duration: DURATION.slow,
          easing: EASE,
        };
        const offset = depth > before.depth ? 24 : -24;
        // The previous page has unmounted. Keep text visible on the first frame.
        animations.push(
          page.animate(
            [
              { transform: `translateX(${offset}px)`, opacity: 0.8 },
              { transform: "translateX(0)", opacity: 1 },
            ],
            transition,
          ),
        );
        if (before.height && next.height && before.height !== next.height) {
          animations.push(
            page.animate(
              [
                { height: before.height + "px" },
                { height: next.height + "px" },
              ],
              transition,
            ),
          );
        }
      }
    }
    return () => {
      observer?.disconnect();
      for (const a of animations) a.cancel();
    };
  }, [last, depth]);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      // On a phone a full-height card keeps its footer at the bottom.
      className="flex min-h-0 flex-col outline-none max-sm:grow"
    >
      {children}
    </div>
  );
}
