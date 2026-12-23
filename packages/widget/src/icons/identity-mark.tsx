import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** FNV-1a, so an id always draws the same mark, on the server and in the browser. */
function seed(id: string) {
  let hash = 0x811c9dc5;
  for (const char of id.toLowerCase())
    hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0;
  return (choices: number) => {
    hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d) >>> 0;
    hash = (hash ^ (hash >>> 12)) >>> 0;
    return hash % choices;
  };
}

const at = (value: number) => Math.round(value * 100) / 100;

/** A round piece of lace: a center, a ring of petals, and pearls around it. */
function lace(id: string, small: boolean): ReactNode {
  const pick = seed(id);
  const folds = [3, 4, 5, 6, 8][pick(5)]!;
  const center = pick(3);
  const petal = pick(4);
  const edge = pick(4);
  const turn = pick(2) * (180 / folds);
  // At 16px only the center and petals are drawn, larger.
  const reach = small ? 9.5 : 6;
  const petals = Array.from({ length: folds }, (_, index) => {
    const spin = `rotate(${at((index * 360) / folds + turn)} 16 16)`;
    if (petal === 0)
      return (
        <circle
          key={index}
          transform={spin}
          cx="16"
          cy={16 - reach}
          r={small ? 3 : 1.7}
        />
      );
    if (petal === 1)
      return (
        <ellipse
          key={index}
          transform={spin}
          cx="16"
          cy={16 - reach}
          rx={small ? 2 : 1.2}
          ry={small ? 4.2 : 2.7}
        />
      );
    if (petal === 2)
      return (
        <rect
          key={index}
          transform={spin}
          x={16 - (small ? 1 : 0.7)}
          y={16 - reach - (small ? 4 : 2.6)}
          width={small ? 2 : 1.4}
          height={small ? 8 : 5.2}
          rx="0.7"
        />
      );
    return (
      <ellipse
        key={index}
        transform={spin}
        cx="16"
        cy={16 - reach}
        rx={small ? 2.4 : 1.6}
        ry={small ? 4.2 : 2.7}
        fill="none"
        stroke="currentColor"
        strokeWidth={small ? 1.6 : 1.1}
      />
    );
  });
  const count = folds < 5 ? folds * 3 : folds * 2;
  const pearls = Array.from({ length: count }, (_, index) => {
    const major = index % (count / folds) === 0;
    const angle = ((index * 360) / count - turn) * (Math.PI / 180);
    const radius = edge === 0 ? 1.15 : major ? 1.7 : 0.8;
    if (edge === 3 && !major) return null;
    return (
      <circle
        key={index}
        cx={at(16 + 11.6 * Math.sin(angle))}
        cy={at(16 - 11.6 * Math.cos(angle))}
        r={radius}
      />
    );
  });
  return (
    <>
      {center === 0 ? (
        <circle cx="16" cy="16" r={small ? 3 : 1.9} />
      ) : center === 1 ? (
        <circle
          cx="16"
          cy="16"
          r={small ? 3 : 2}
          fill="none"
          stroke="currentColor"
          strokeWidth={small ? 1.8 : 1.2}
        />
      ) : null}
      {petals}
      {small ? null : pearls}
      {!small && edge === 2 ? (
        <circle
          cx="16"
          cy="16"
          r="9.4"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.7"
        />
      ) : null}
    </>
  );
}

/** Places on a 5 by 5 grid, as steps from the middle. Each mirrors onto every side. */
const INNER = [
  [1, 0],
  [1, 1],
] as const;
const OUTER = [
  [2, 0],
  [2, 1],
  [2, 2],
] as const;

/** A square piece of weave: threads, with pearls where they cross. */
function weave(id: string, small: boolean): ReactNode {
  const pick = seed(id);
  const step = small ? 8 : 5;
  const thread = pick(7);
  // Mirrored on every side, or turning like a pinwheel.
  const turning = pick(2) === 1;
  // At most one empty place in each ring, so nothing reads as loose dots.
  const inner = [
    [2, 1],
    [1, 3],
    [3, 0],
    [0, 2],
    [2, 3],
  ][pick(5)]!;
  const outer = [
    [2, 1, 2],
    [3, 0, 2],
    [1, 2, 0],
    [2, 0, 3],
    [0, 1, 3],
    [1, 1, 2],
    [0, 3, 1],
  ][pick(7)]!;
  const pearls = ([x, y]: readonly [number, number], kind: number) => {
    if (!kind) return [];
    const turns = [
      [x, y],
      [-y, x],
      [-x, -y],
      [y, -x],
    ];
    const spots = new Set(
      (turning ? turns : [...turns, ...turns.map(([a, b]) => [b!, a!])]).map(
        ([a, b]) => `${a! || 0},${b! || 0}`,
      ),
    );
    return [...spots].map((spot) => {
      const [a, b] = spot.split(",").map(Number) as [number, number];
      const place = { cx: 16 + a * step, cy: 16 + b * step };
      return kind === 3 ? (
        <circle
          key={spot}
          {...place}
          r={small ? 2.2 : 1.6}
          fill="none"
          stroke="currentColor"
          strokeWidth={small ? 1.6 : 1}
        />
      ) : (
        <circle
          key={spot}
          {...place}
          r={kind === 1 ? (small ? 1.6 : 0.95) : small ? 2.8 : 1.8}
        />
      );
    });
  };
  const far = small ? 8 : 10;
  const near = 5;
  const lines = [
    `M16 ${16 - far}V${16 + far}M${16 - far} 16H${16 + far}`,
    `M${16 - far} ${16 - far}L${16 + far} ${16 + far}M${16 + far} ${16 - far}L${16 - far} ${16 + far}`,
    `M16 ${16 - far}L${16 + far} 16L16 ${16 + far}L${16 - far} 16Z`,
    `M${16 - far} ${16 - far}H${16 + far}V${16 + far}H${16 - far}Z`,
    `M${16 - near} ${16 - far}V${16 + far}M${16 + near} ${16 - far}V${16 + far}M${16 - far} ${16 - near}H${16 + far}M${16 - far} ${16 + near}H${16 + far}`,
    `M${16 - near} ${16 - far}V${16 + near}H${16 + far}M${16 + near} ${16 + far}V${16 - near}H${16 - far}`,
    `M16 ${16 - near}L${16 + near} 16L16 ${16 + near}L${16 - near} 16ZM${16 - far} ${16 - far}L${16 - near} ${16 - near}M${16 + far} ${16 - far}L${16 + near} ${16 - near}M${16 - far} ${16 + far}L${16 - near} ${16 + near}M${16 + far} ${16 + far}L${16 + near} ${16 + near}`,
  ][thread];
  return (
    <>
      <path
        d={lines}
        fill="none"
        stroke="currentColor"
        strokeWidth={small ? 1.4 : 0.8}
      />
      <circle cx="16" cy="16" r={small ? 2.8 : pick(2) ? 2.2 : 1.4} />
      {INNER.map((place, index) => pearls(place, inner[index]!))}
      {small ? null : OUTER.map((place, index) => pearls(place, outer[index]!))}
    </>
  );
}

const SIZES = {
  16: "size-4",
  24: "size-6",
  32: "size-8",
  48: "size-12",
} as const;

/**
 * The mark of something a builder named: round lace for an agent, a square of
 * weave for a package. It is drawn from the id, so it never changes and a list
 * of them is not a column of one glyph. It says which one, never how it is doing: state stays
 * in the status pill. It is one color, the text's own.
 */
export function IdentityMark({
  id,
  kind,
  size = 32,
  className,
}: {
  id: string;
  kind: "agent" | "package";
  size?: keyof typeof SIZES;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      data-identity={kind}
      className={cn(
        "bg-aomi-surface-2 text-aomi-fg flex shrink-0 items-center justify-center overflow-hidden",
        kind === "agent"
          ? "rounded-full"
          : size === 16
            ? "rounded-check"
            : "rounded-control",
        SIZES[size],
        className,
      )}
    >
      <svg viewBox="0 0 32 32" fill="currentColor" className="size-full">
        {kind === "agent" ? lace(id, size === 16) : weave(id, size === 16)}
      </svg>
    </span>
  );
}
