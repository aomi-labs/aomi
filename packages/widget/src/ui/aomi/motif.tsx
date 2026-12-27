import { cn } from "@/lib/cn";
import { useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";

/**
 * Aomi's six motifs as row-height glyphs. Each one means a single thing, and
 * its state always sits beside a word that says the same: a motif never
 * carries information alone, and it is never decoration. A state that is
 * still happening loops slowly; one that has ended plays once, then rests.
 *
 *   pearl    what you asked for, waiting to happen
 *   thread   two things that are connected
 *   orbit    Eclipse while Aomi works, Found it after success
 *   veil     what protects this request, and how much of it
 *   ripple   something leaving for the chain, or landed there
 *   horizon  the time an offer has left
 */
export type MotifState =
  | { name: "pearl"; state?: "open" | "held" | "set" }
  | { name: "thread"; state?: "loose" | "joined" }
  | { name: "orbit"; state?: "still" | "working" }
  | { name: "veil"; layers?: 0 | 1 | 2 | 3; checking?: boolean }
  | { name: "ripple"; state?: "sending" | "landed" | "broken" }
  | {
      name: "horizon";
      /** 1 is all the time left, 0 is none. */ left?: number;
    };

const ARCS = [
  "M5.2 11.5a2.8 2.8 0 0 1 5.6 0",
  "M3.1 11.5a4.9 4.9 0 0 1 9.8 0",
  "M1 11.5a7 7 0 0 1 14 0",
];

// A cutout follows the moon in front. Behind, the planet cuts out the moon.
// Both masks use the same local coordinates, independent of size and surface.
function Orbit({ working }: { working: boolean }) {
  const id = useId();
  const previous = useRef(working);
  const star = useRef<SVGGElement>(null);
  useLayoutEffect(() => {
    // A trace mounted from history has never been working in this slot.
    if (previous.current && !working) star.current?.classList.add("aui-found-live");
    previous.current = working;
  }, [working]);

  if (!working) return (
    <g ref={star} data-found="" fill="currentColor" stroke="none">
      <path data-motion="star" d="M8 3.2Q9.04 7.36 13.2 8.4Q9.04 9.44 8 13.6Q6.96 9.44 2.8 8.4Q6.96 7.36 8 3.2Z" />
      <circle data-motion="rise" cx="13.4" cy="3.2" r="1.45" />
    </g>
  );
  const bounds = { x: -2, y: -2, width: 20, height: 20 };
  return (
    <g data-eclipse="" fill="currentColor" stroke="none">
      <mask id={id + "-front"} maskUnits="userSpaceOnUse" {...bounds}>
        <rect {...bounds} fill="white" />
        <circle data-motion="orbit" r="2.5" fill="black" />
      </mask>
      <mask id={id + "-back"} maskUnits="userSpaceOnUse" {...bounds}>
        <rect {...bounds} fill="white" />
        <circle cx="8" cy="8" r="4.9" fill="black" />
      </mask>
      <circle cx="8" cy="8" r="3.9" mask={`url(#${id}-front)`} />
      <g mask={`url(#${id}-back)`}>
        <circle data-motion="orbit" data-behind="" r="1.45" />
      </g>
      <circle data-motion="orbit" r="1.45" />
    </g>
  );
}

function draw(motif: MotifState): ReactNode {
  switch (motif.name) {
    case "pearl": {
      const { state = "open" } = motif;
      return (
        <>
          <circle cx="8" cy="8" r="5.25" />
          {state === "open" ? (
            <path data-motion="shine" d="M5.6 7.4A2.6 2.6 0 0 1 7.7 5.5" />
          ) : (
            <circle
              key={state}
              data-motion={state === "set" ? "fill" : "breathe"}
              cx="8"
              cy="8"
              r="5.25"
              fill="currentColor"
              stroke="none"
            />
          )}
        </>
      );
    }
    case "thread":
      return (
        <>
          <circle cx="2.75" cy="5" r="1.75" fill="currentColor" stroke="none" />
          <circle
            cx="13.25"
            cy="5"
            r="1.75"
            fill="currentColor"
            stroke="none"
          />
          <path
            key={motif.state}
            data-motion={motif.state === "loose" ? "drift" : "pull"}
            d="M2.75 5C3.6 13.4 12.4 13.4 13.25 5"
            strokeDasharray={motif.state === "loose" ? "2.2 2.6" : undefined}
          />
        </>
      );
    case "orbit":
      return <Orbit working={motif.state === "working"} />;
    case "veil": {
      const { layers = 3, checking = false } = motif;
      return (
        <>
          <circle cx="8" cy="12" r="1.25" fill="currentColor" stroke="none" />
          {ARCS.map((arc, index) => (
            <path
              key={arc + checking}
              d={arc}
              data-motion={
                checking ? "check" : index < layers ? "close" : undefined
              }
              style={{ "--motif-step": index } as CSSProperties}
              opacity={checking || index < layers ? 1 : 0.28}
              strokeDasharray={checking || index < layers ? undefined : "1 2"}
            />
          ))}
        </>
      );
    }
    case "ripple": {
      const { state = "landed" } = motif;
      const once = state === "broken" ? "break" : "land";
      return (
        <>
          <circle cx="8" cy="8" r="1.6" fill="currentColor" stroke="none" />
          <circle
            key={`near-${state}`}
            data-motion={state === "sending" ? "ripple" : once}
            cx="8"
            cy="8"
            r="4.1"
            strokeDasharray={state === "broken" ? "8 4.9" : undefined}
          />
          <circle
            key={`far-${state}`}
            data-motion={state === "sending" ? "ripple-late" : once}
            cx="8"
            cy="8"
            r="6.75"
            opacity=".5"
            strokeDasharray={state === "broken" ? "9 12.2" : undefined}
          />
        </>
      );
    }
    case "horizon": {
      const left = Math.max(0, Math.min(1, motif.left ?? 1));
      // The sun is cut by the horizon: it sinks as the time runs out.
      const top = 11 - 8 * left;
      const r = 3.6;
      const centre = top + r;
      const half = Math.sqrt(Math.max(0, r * r - (11 - centre) ** 2));
      return (
        <>
          <path d="M1 11h14" />
          <path
            key={left > 0 ? "open" : "expired"}
            data-motion={left > 0 ? "shimmer" : "still"}
            d="M4 13.75h8"
            opacity=".45"
          />
          {left > 0 ? (
            centre + r <= 11 ? (
              <circle
                cx="8"
                cy={centre}
                r={r}
                fill="currentColor"
                stroke="none"
              />
            ) : (
              <path
                d={`M${8 - half} 11A${r} ${r} 0 ${centre < 11 ? 1 : 0} 1 ${8 + half} 11Z`}
                fill="currentColor"
                stroke="none"
              />
            )
          ) : null}
        </>
      );
    }
  }
}

export function Motif({
  className,
  ...motif
}: MotifState & { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      aria-hidden="true"
      data-motif={motif.name}
      className={cn("aui-motif size-4 shrink-0", className)}
    >
      {draw(motif)}
    </svg>
  );
}

type IconProps = { className?: string };
/** The guard policies as veils: the lighter the policy, the fewer the layers. */
export const VeilStrict = (props: IconProps) => (
  <Motif name="veil" layers={3} {...props} />
);
export const VeilBalanced = (props: IconProps) => (
  <Motif name="veil" layers={2} {...props} />
);
export const VeilOpen = (props: IconProps) => (
  <Motif name="veil" layers={0} {...props} />
);
