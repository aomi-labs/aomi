"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { still } from "@/ui/aomi/motion";

export type MarkState =
  | "idle"
  | "hello"
  | "work"
  | "wait"
  | "ask"
  | "done"
  | "fail";

/** The small ring. At rest it is the logo's own; each state bends it a little. */
type Shape = {
  /** 0 is a circle, 1 a four-pointed star. */
  star: number;
  radius: number;
  hole: number;
  /** How far the hole is filled, from the bottom. */
  fill: number;
  /** The part that is missing, in degrees. */
  gap: number;
  turn: number;
  /** 1 is a question mark in its place. */
  ask: number;
};
const RING: Shape = {
  star: 0,
  radius: 94.2,
  hole: 54,
  fill: 0,
  gap: 0,
  turn: 0,
  ask: 0,
};
const KEYS = Object.keys(RING) as (keyof Shape)[];
const SHAPES: Record<MarkState, Shape> = {
  idle: RING,
  hello: RING,
  work: RING,
  wait: { ...RING, radius: 100, hole: 62, fill: 0.56 },
  ask: { ...RING, ask: 1 },
  done: { ...RING, star: 1, radius: 134, hole: 0 },
  fail: { ...RING, gap: 97, turn: 24 },
};

/** The outline's points: their angle, and how far in the star's sides bend. */
const POINTS = Array.from({ length: 160 }, (_, i) => {
  const t = (i % 40) / 40;
  const bend = 0.4 * t * (1 - t);
  const x = bend + (1 - t) ** 2;
  const y = bend + t ** 2;
  return {
    angle: Math.atan2(y, x) + (Math.floor(i / 40) * Math.PI) / 2,
    reach: Math.hypot(x, y),
  };
});
/** Where the ring breaks open: the lower left, over the big one. */
const BREAK = 0.75 * Math.PI;
const at = (radius: number, angle: number) =>
  `${(radius * Math.cos(angle)).toFixed(1)} ${(radius * Math.sin(angle)).toFixed(1)}`;

function outline({ star, radius, hole, fill, gap }: Shape, solid = false) {
  const half = (Math.max(0, gap) * Math.PI) / 360;
  const points = POINTS.map(({ angle, reach }) => ({
    angle: (angle - BREAK + 2 * Math.PI) % (2 * Math.PI),
    reach,
  }))
    .filter(({ angle }) => angle >= half && angle <= 2 * Math.PI - half)
    .sort((a, b) => a.angle - b.angle);
  const outer = points.map(({ angle, reach }) =>
    at(radius * (1 + (reach - 1) * star), angle + BREAK),
  );
  if (solid || hole < 1) return `M${outer.join("L")}Z`;
  const inner = points.map(({ angle }) => at(hole, angle + BREAK)).reverse();
  const ring = `M${outer.join("L")}${gap > 1 ? "L" : "ZM"}${inner.join("L")}Z`;
  if (fill < 0.01) return ring;
  // Past the hole's edge, so no seam shows between the two.
  const level = Math.min(1, fill);
  const r = hole + 6;
  const y = r * (1 - 2 * level);
  const x = Math.sqrt(r * r - y * y);
  return `${ring}M${x} ${y}A${r} ${r} 0 ${level > 0.5 ? 1 : 0} 1 ${-x} ${y}Z`;
}

/** Everything that moves, and its speed. Laps count in whole turns. */
type Body = { shape: Shape; speed: Shape; lap: number; lapSpeed: number };
const ZERO = Object.fromEntries(KEYS.map((key) => [key, 0])) as Shape;

const lapped = (lap: number) => `rotate(${(lap * 360).toFixed(2)} 181 181)`;
const placed = ({ turn }: Shape) =>
  `translate(267.765 94.235) rotate(${turn.toFixed(2)})`;
const grown = (scale: number) => `scale(${Math.max(0, scale).toFixed(3)})`;

function draw(svg: SVGSVGElement, { shape, lap }: Body) {
  const set = (part: string, name: string, value: string) =>
    svg
      .querySelectorAll(`[data-part="${part}"]`)
      .forEach((element) => element.setAttribute(name, value));
  set("lap", "transform", lapped(lap));
  set("place", "transform", placed(shape));
  set("cut", "d", outline({ ...shape, gap: 0 }, true));
  set("ring", "d", outline(shape));
  set("ring", "transform", grown(1 - shape.ask));
  set("ask", "transform", grown(shape.ask));
}

/** Springs `body` to `target` and the lap to `laps`; returns what stops it. */
function settle(
  svg: SVGSVGElement,
  body: Body,
  target: Shape,
  laps: { current: number },
) {
  const rest = () => {
    body.shape = { ...target };
    body.speed = { ...ZERO };
    body.lap = body.lapSpeed = laps.current = 0;
    draw(svg, body);
  };
  if (still()) {
    rest();
    return;
  }
  let frame = 0;
  let last = performance.now();
  const step = (now: number) => {
    // Four small steps a frame keep the springs steady on a slow device.
    const dt = Math.min(0.04, (now - last) / 1000) / 4;
    last = now;
    for (let i = 0; i < 4; i++) {
      for (const key of KEYS) {
        const pull = (target[key] - body.shape[key]) * 170;
        // Only the star and the question mark may swing past their size.
        const drag = key === "gap" || key === "fill" ? 26 : 17;
        body.speed[key] += (pull - body.speed[key] * drag) * dt;
        body.shape[key] += body.speed[key] * dt;
      }
      const pull = (laps.current - body.lap) * 34;
      body.lapSpeed += (pull - body.lapSpeed * 11.5) * dt;
      body.lap += body.lapSpeed * dt;
    }
    const near = KEYS.every(
      (key) =>
        Math.abs(target[key] - body.shape[key]) < 0.004 &&
        Math.abs(body.speed[key]) < 0.05,
    );
    if (near && Math.abs(laps.current - body.lap) < 0.001) return rest();
    draw(svg, body);
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}

/**
 * The Aomi mark, the only thing that acts out a turn. It is always our two
 * rings in one colour. The small one goes round once for each new step, fills
 * half way when there is something to sign, turns into a question mark or, when
 * the work came off, a star, and breaks open when it failed. The gap between
 * the rings is a mask on the big one, so it follows whatever the small one is.
 */
export function LivingMark({
  state = "idle",
  step = 0,
  size = 26,
  className,
}: {
  state?: MarkState;
  /** Steps so far: each new one is a lap. */
  step?: number;
  size?: number;
  className?: string;
}) {
  const mask = `aomi-mark-${useId().replace(/\W/g, "")}`;
  const svg = useRef<SVGSVGElement>(null);
  // React draws the first shape only; from there the springs do.
  const [first] = useState(SHAPES[state]);
  const body = useRef<Body>({
    shape: { ...first },
    speed: { ...ZERO },
    lap: 0,
    lapSpeed: 0,
  });
  const laps = useRef(0);
  // It finishes arriving when the work starts under it.
  const arriving = useRef(false);
  arriving.current =
    state === "hello" || (arriving.current && state === "work");
  const seen = useRef({ state, step });
  useEffect(() => {
    const before = seen.current;
    seen.current = { state, step };
    if (!svg.current || (before.state === state && before.step === step))
      return;
    // One lap at a time, with at most one more to come.
    if (state === "work" && (before.state !== "work" || step > before.step))
      laps.current = Math.min(
        laps.current + 1,
        Math.ceil(body.current.lap + 0.01) + 1,
      );
    if (state === "done" && before.state !== "done")
      body.current.shape.turn = -90;
    return settle(svg.current, body.current, SHAPES[state], laps);
  }, [state, step]);

  return (
    <svg
      ref={svg}
      data-state={state}
      data-arriving={arriving.current || undefined}
      className={cn("aui-living-mark text-aomi-fg block shrink-0", className)}
      width={size}
      height={size}
      viewBox="0 0 362 362"
      fill="currentColor"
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
        <g data-mark="ring">
          <g data-part="lap">
            <g data-part="place" transform={placed(first)}>
              <path
                data-part="cut"
                d={outline({ ...first, gap: 0 }, true)}
                fill="black"
                stroke="black"
                strokeWidth="51"
                strokeLinejoin="round"
              />
            </g>
          </g>
        </g>
      </mask>
      <g mask={`url(#${mask})`}>
        <circle
          data-mark="big"
          cx="181"
          cy="181"
          r="155.15"
          fill="none"
          stroke="currentColor"
          strokeWidth="51.7"
        />
      </g>
      <g data-mark="ring">
        <g data-part="lap">
          <g data-part="place" transform={placed(first)}>
            <path
              data-part="ring"
              d={outline(first)}
              transform={grown(1 - first.ask)}
            />
            <g data-part="ask" transform={grown(first.ask)}>
              <path
                d="M-46-50A46 46 0 1 1 18-4C2 5 0 14 0 28"
                fill="none"
                stroke="currentColor"
                strokeWidth="36"
                strokeLinecap="round"
              />
              <circle cy="80" r="22" />
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}
