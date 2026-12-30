"use client";

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { cn } from "@/lib/cn";

/** The timings of design-tokens.css, for animations started from script. */
export const DURATION = { fast: 90, base: 120, slow: 150, popup: 220 } as const;
export const EASE = "cubic-bezier(.2,.8,.2,1)";

export const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

/** Nothing moves: reduced motion, or no browser to animate in. */
export const still = (): boolean =>
  typeof window === "undefined" ||
  typeof window.matchMedia !== "function" ||
  window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
  typeof Element.prototype.animate !== "function";

type Place = { box: DOMRect; at: number };
const MarkerContext = createContext<RefObject<Place | null> | null>(null);

/** The items one `Marker` travels between. Its box must be `isolate`. */
export function MarkerGroup({ children }: { children: ReactNode }) {
  return (
    <MarkerContext.Provider value={useRef<Place | null>(null)}>
      {children}
    </MarkerContext.Provider>
  );
}

/**
 * Says where you are. Render it inside the current item (`relative`): it
 * arrives from the place of the item before, behind every label on the way.
 */
export function Marker({ className }: { className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useContext(MarkerContext);
  useIsomorphicLayoutEffect(() => {
    const el = ref.current;
    if (!el || !last) return;
    const from = last.current;
    last.current = null;
    // Older than this, it was another visit and not a move.
    if (from && performance.now() - from.at < 400 && !still()) {
      const to = el.getBoundingClientRect();
      const move = `translate(${from.box.left - to.left}px, ${from.box.top - to.top}px)`;
      if (to.width && to.height && from.box.width) {
        const x = from.box.width / to.width;
        const y = from.box.height / to.height;
        // Scaling is cheap where width and height are not. The corners are
        // drawn the other way round, so they come out with their own radius.
        const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
        el.animate(
          [
            {
              transform: `${move} scale(${x}, ${y})`,
              borderRadius: `${r / x}px / ${r / y}px`,
            },
            { transform: "none", borderRadius: `${r}px` },
          ],
          { duration: 140, easing: EASE },
        );
      }
    }
    // Read mid-way too, so a quick second choice starts from where it is.
    return () => {
      last.current = {
        box: el.getBoundingClientRect(),
        at: performance.now(),
      };
    };
  }, [last]);
  return (
    <span
      ref={ref}
      aria-hidden
      data-marker=""
      className={cn(
        "pointer-events-none absolute top-0 left-0 -z-10 size-full origin-top-left",
        className,
      )}
    />
  );
}

/** How a popup and its backdrop come in. `LiftOut` is the way out. */
export const liftIn =
  "animate-in fade-in-0 zoom-in-96 slide-in-from-bottom-6 ease-aomi duration-popup motion-reduce:animate-none";
/** On a phone a popup that fills the screen slides up from its lower edge. */
export const riseIn =
  "max-sm:fade-in-100 max-sm:zoom-in-100 max-sm:slide-in-from-bottom-full";
export const dimIn =
  "animate-in fade-in-0 duration-popup ease-linear motion-reduce:animate-none";

const BACKDROP = '[data-slot="modal-backdrop"]';
let leaving: HTMLElement[] = [];
let arrived = 0;

/** A lifeless copy of `el`, scrolled the same and safe to put beside it. */
function ghostOf(el: HTMLElement) {
  const ghost = el.cloneNode(true) as HTMLElement;
  const from = [el, ...el.querySelectorAll("*")];
  const copies = [ghost, ...ghost.querySelectorAll<HTMLElement>("*")];
  const tops = from.map((node) => node.scrollTop);
  for (const node of copies) {
    for (const name of [
      "id",
      "role",
      "aria-modal",
      "data-testid",
      "data-state",
    ])
      node.removeAttribute(name);
    node.style.animation = node.style.transition = "none";
  }
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  // Clicks already belong to the page underneath.
  ghost.style.pointerEvents = "none";
  ghost.querySelectorAll("iframe").forEach((node) => node.remove());
  return {
    ghost,
    /** Into its old parent, or a copy of it when that left the page too. */
    place: (parent: Element | null) => {
      let outer: HTMLElement = ghost;
      while (parent && !parent.isConnected) {
        const shell = parent.cloneNode(false) as HTMLElement;
        shell.append(outer);
        outer = shell;
        parent = parent.parentElement;
      }
      parent?.append(outer);
      copies.forEach((node, i) => {
        node.style.pointerEvents = "none";
        if (tops[i]) node.scrollTop = tops[i];
      });
      return () => outer.remove();
    },
  };
}

/**
 * The way out of a popup: put it last inside the popup's root, whose card is
 * `data-lift`. The owner just unmounts the popup, and a copy fades away in its
 * place. When one popup takes over from another, the page stays dimmed.
 */
export function LiftOut() {
  const ref = useRef<HTMLSpanElement>(null);
  useIsomorphicLayoutEffect(() => {
    const el = ref.current?.parentElement;
    if (!el || still()) return;
    arrived = performance.now();
    if (leaving.length)
      el.querySelectorAll<HTMLElement>(BACKDROP).forEach((node) => {
        node.style.animation = "none";
      });
    return () => {
      if (!el.isConnected) return;
      const { ghost, place } = ghostOf(el);
      const home = el.parentElement;
      const at = performance.now();
      leaving.push(el);
      queueMicrotask(() => {
        // Still there (a dev remount), or it left inside another popup.
        const inner = leaving.some(
          (other) => other !== el && other.contains(el),
        );
        queueMicrotask(() => {
          leaving = leaving.filter((other) => other !== el);
        });
        if (el.isConnected || inner) return;
        const remove = place(home);
        const taken = arrived >= at;
        const parts = [
          ghost,
          ...ghost.querySelectorAll<HTMLElement>(BACKDROP + ", [data-lift]"),
        ];
        for (const part of parts) {
          const dims = part.matches(BACKDROP);
          if (!dims && !part.matches("[data-lift]")) continue;
          if (dims && taken) part.style.visibility = "hidden";
          const fills = part.offsetHeight >= window.innerHeight;
          const last = dims
            ? { opacity: 0 }
            : fills
              ? { transform: "translateY(100%)" }
              : { opacity: 0, transform: "translateY(16px) scale(.97)" };
          const out = part.animate(last, {
            duration: DURATION.slow,
            easing: "ease-in",
            fill: "forwards",
          });
          out.onfinish = out.oncancel = remove;
        }
      });
    };
  }, []);
  return <span ref={ref} hidden />;
}

/**
 * Put it inside whatever stands in for content that is loading. When that
 * goes, the content that takes its place fades in; what was there stays still.
 */
export function FadeNext() {
  const ref = useRef<HTMLSpanElement>(null);
  useIsomorphicLayoutEffect(() => {
    const el = ref.current;
    if (!el || still()) return;
    return () => {
      const around: [Element, Set<Element>][] = [];
      for (let up = el.parentElement; up; up = up.parentElement)
        around.push([up, new Set(up.children)]);
      queueMicrotask(() => {
        if (el.isConnected) return;
        const home = around.find(([box]) => box.isConnected);
        if (!home) return;
        for (const child of home[0].children)
          if (!home[1].has(child))
            child.animate(
              { opacity: [0, 1] },
              { duration: DURATION.slow, easing: "linear" },
            );
      });
    };
  }, []);
  return <span ref={ref} hidden />;
}

/** Content that takes the place of other content slides in from the side it
 * was reached from: the right going in (1), the left coming back (-1). */
export const slideIn = (el: HTMLElement, from: 1 | -1) =>
  el.animate(
    [
      { transform: `translateX(${from * 40}px)`, opacity: 0 },
      { transform: "none", opacity: 1 },
    ],
    { duration: DURATION.popup, easing: EASE },
  );

/** A change of page is a short fade of the content; nothing around it moves. */
export function usePageFade<T extends HTMLElement>(page: string) {
  const ref = useRef<T>(null);
  const last = useRef(page);
  useIsomorphicLayoutEffect(() => {
    if (last.current === page) return;
    last.current = page;
    if (!still())
      ref.current?.animate(
        { opacity: [0, 1] },
        { duration: DURATION.base, easing: "linear" },
      );
  }, [page]);
  return ref;
}
