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

const LINE = { fill: "none", stroke: "currentColor", strokeWidth: 2.4 };

/** One or two round shapes, drawn pointing up. `solid` picks the second version. */
const ROUND: ((solid: boolean) => ReactNode)[] = [
  // A pearl inside a ring.
  (solid) => (
    <>
      <circle cx="16" cy="16" r="7.8" {...LINE} />
      <circle cx="16" cy={solid ? 13 : 16} r="3.2" />
    </>
  ),
  // A half, and its pearl.
  (solid) => (
    <>
      <path d="M7 16.5a9 9 0 0 0 18 0Z" />
      <circle
        cx="16"
        cy="10.4"
        r={solid ? 3.2 : 2.4}
        {...(solid ? {} : { ...LINE, strokeWidth: 2 })}
      />
    </>
  ),
  // A crescent, open or closing on a pearl.
  (solid) => (
    <>
      <path d="M8.6 10.9a9 9 0 1 0 14.8 0a7.6 7.6 0 1 1-14.8 0Z" />
      {solid ? <circle cx="16" cy="12.4" r="3" /> : null}
    </>
  ),
  // A planet and its moon.
  (solid) => (
    <>
      {solid ? (
        <circle cx="16" cy="18.6" r="6.4" />
      ) : (
        <circle cx="16" cy="18.6" r="5.2" {...LINE} />
      )}
      <circle cx="16" cy="8.6" r="2.4" />
    </>
  ),
  // Two halves that slid apart.
  (solid) => (
    <path
      d={
        solid
          ? "M15.2 7a8 8 0 0 0 0 16ZM16.8 9a8 8 0 0 1 0 16Z"
          : "M15.2 8a8 8 0 0 0 0 16ZM24.8 8a8 8 0 0 0 0 16Z"
      }
    />
  ),
  // Two rounds that meet.
  (solid) => (
    <>
      <circle cx="16" cy="12" r="4.8" {...LINE} />
      {solid ? (
        <circle cx="16" cy="21.4" r="4.4" />
      ) : (
        <circle cx="16" cy="20" r="4.8" {...LINE} />
      )}
    </>
  ),
];

/** An agent: one or two round shapes, turned to one of eight directions. */
function round(id: string): ReactNode {
  const pick = seed(id);
  const shape = ROUND[pick(ROUND.length)]!(pick(2) === 1);
  return <g transform={`rotate(${pick(8) * 45} 16 16)`}>{shape}</g>;
}

/** One part of a tile: a quarter round turned one of four ways, a disc, or a square. */
function part(shape: number, turn: number, x: number, y: number) {
  const key = `${x},${y}`;
  if (shape === 0)
    return (
      <path
        key={key}
        transform={`rotate(${turn * 90} ${x + 4.5} ${y + 4.5})`}
        d={`M${x} ${y}h9a9 9 0 0 1-9 9Z`}
      />
    );
  if (shape === 1)
    return <circle key={key} cx={x + 4.5} cy={y + 4.5} r="3.4" />;
  return <path key={key} d={`M${x + 1.5} ${y + 1.5}h6v6h-6Z`} />;
}

/** A package: a square of two quarter rounds and, most often, a smaller pair between them. */
function tile(id: string): ReactNode {
  const pick = seed(id);
  const turn = pick(4);
  const flip = pick(2) * 2;
  const mirrored = pick(2) === 1;
  const [left, right] = mirrored ? [16, 7] : [7, 16];
  // Quarter rounds again, discs, squares, or nothing.
  const pair = pick(4);
  const pairTurn = pick(4);
  return (
    <>
      {part(0, turn, left, 7)}
      {part(0, turn + flip, right, 16)}
      {pair === 3 ? null : part(pair, pairTurn, right, 7)}
      {pair === 3 ? null : part(pair, pairTurn + flip, left, 16)}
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
 * The mark of something a builder named that has no icon of its own: one or two
 * round shapes for an agent, a square of two or four parts for a package. It is drawn
 * from the id, so it never changes and a list is not a column of one glyph. It
 * says which one, never how it is doing: state stays in the status pill. It is
 * one color, the text's own, and the same drawing at every size.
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
        {kind === "agent" ? round(id) : tile(id)}
      </svg>
    </span>
  );
}
