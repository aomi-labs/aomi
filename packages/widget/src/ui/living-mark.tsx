"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";

export type MarkState = "idle" | "hello" | "work" | "wait" | "done" | "fail";

/**
 * The Aomi mark drawn from its two rings, so the small one can move: it hops
 * around the big one while Aomi works, asks while it waits for the reader,
 * lands when the work is done and shakes once when it fails. The gap between
 * the rings is a mask on the big one, so it follows the small ring.
 */
export function LivingMark({
  state = "idle",
  size = 26,
  className,
}: {
  state?: MarkState;
  size?: number;
  className?: string;
}) {
  const mask = `aomi-mark-${useId().replace(/\W/g, "")}`;
  const svg = useRef<SVGSVGElement>(null);
  const [shown, setShown] = useState(state);
  useEffect(() => {
    if (state === shown) return;
    // The rings finish arriving, and a lap in flight, before the mood changes.
    const lap = svg.current
      ?.getAnimations?.({ subtree: true })
      .find((animation) =>
        /-(hop|hello)$/.test((animation as CSSAnimation).animationName ?? ""),
      );
    const timing = lap?.effect?.getComputedTiming();
    const left =
      typeof timing?.duration === "number"
        ? (1 - (timing.progress ?? 1)) * timing.duration
        : 0;
    if (left < 16) return setShown(state);
    const timer = setTimeout(() => setShown(state), left);
    return () => clearTimeout(timer);
  }, [state, shown]);

  return (
    <svg
      ref={svg}
      data-state={shown}
      className={cn("aui-living-mark text-aomi-fg block shrink-0", className)}
      width={size}
      height={size}
      viewBox="0 0 362 362"
      fill="none"
      aria-hidden="true"
    >
      <mask
        id={mask}
        maskUnits="userSpaceOnUse"
        x="-60"
        y="-60"
        width="482"
        height="482"
      >
        <rect x="-60" y="-60" width="482" height="482" fill="white" />
        <g data-mark="lap">
          <circle
            data-mark="ring"
            cx="267.765"
            cy="94.235"
            r="120"
            fill="black"
          />
        </g>
      </mask>
      <g mask={`url(#${mask})`}>
        <circle
          data-mark="big"
          cx="181"
          cy="181"
          r="155.15"
          stroke="currentColor"
          strokeWidth="51.7"
        />
      </g>
      <g data-mark="lap">
        <circle
          data-mark="ring"
          className="aui-living-mark-ring"
          cx="267.765"
          cy="94.235"
          r="74.12"
          stroke="currentColor"
          strokeWidth="40.22"
        />
      </g>
    </svg>
  );
}
