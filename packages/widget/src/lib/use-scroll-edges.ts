import { useEffect, useRef } from "react";

/** Fade only the edges that have more content beyond them. */
export function useScrollEdges<T extends HTMLElement>(
  enabled: boolean,
  resetKey?: string,
) {
  const viewport = useRef<T>(null);
  useEffect(() => {
    const el = viewport.current;
    if (!enabled || !el) return;
    el.scrollTop = 0;
    const edges = () => {
      const remaining = el.scrollHeight - el.clientHeight - el.scrollTop;
      const fade = (distance: number) => Math.min(36, Math.max(0, distance));
      const top = fade(el.scrollTop);
      const bottom = fade(remaining);
      el.style.maskImage =
        top || bottom
          ? `linear-gradient(transparent, black ${top}px, black calc(100% - ${bottom}px), transparent)`
          : "";
    };
    edges();
    el.addEventListener("scroll", edges, { passive: true });
    // A fold can open past the content's own box.
    el.addEventListener("transitionend", edges);
    const resize =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(edges);
    resize?.observe(el);
    if (el.firstElementChild) resize?.observe(el.firstElementChild);
    return () => {
      resize?.disconnect();
      el.removeEventListener("scroll", edges);
      el.removeEventListener("transitionend", edges);
      el.style.maskImage = "";
    };
  }, [enabled, resetKey]);

  return viewport;
}
