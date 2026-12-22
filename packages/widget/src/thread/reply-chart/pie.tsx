"use client";

import { useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

import { formatValue } from "./format";
import type { PieChart, ChartRow as Row } from "@aomi-labs/client/trace";
import { TONES } from "./tones";

export type Label = (id: string) => ReactNode;

export const rowName = (row: Row, label: Label) =>
  row.entity ? label(row.id) : row.id;

/**
 * Parts of one total: a ring beside its legend. The legend carries every
 * name, share and value as text; pointing at a row or a sector (or tapping,
 * to keep it) lifts that slice and reads it in the middle of the ring.
 */
export function Pie({ chart, label }: { chart: PieChart; label: Label }) {
  const { rows, total, metric } = chart;
  const [pointed, setPointed] = useState<number | null>(null);
  const [kept, setKept] = useState<number | null>(null);
  const active = pointed ?? kept;

  const shares = rows.map((row) => (row.value / total) * 100);
  const starts = shares.map((_, index) =>
    shares.slice(0, index).reduce((sum, share) => sum + share, 0),
  );
  const bind = (index: number) => ({
    onPointerEnter: () => setPointed(index),
    onPointerLeave: () => setPointed(null),
    onClick: () => setKept((current) => (current === index ? null : index)),
  });
  const focused = active === null ? null : rows[active]!;

  return (
    <div className="@[32rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @[32rem]:gap-8 grid items-center gap-4">
      <div className="@[32rem]:max-w-[216px] relative mx-auto w-full max-w-[170px]">
        <svg
          viewBox="0 0 220 220"
          role="img"
          aria-label={`Pie chart of ${rows.length} parts. The list beside it has each value.`}
          className="block w-full overflow-visible"
        >
          {rows.map((row, index) => {
            const share = shares[index]!;
            // A sliver of surface between sectors; a thin slice keeps most of itself.
            const gap = Math.min(0.57, share * 0.12);
            return (
              <circle
                key={row.id}
                {...bind(index)}
                cx={110}
                cy={110}
                r={87}
                fill="none"
                pathLength={100}
                strokeWidth={active === index ? 36 : 31}
                strokeDasharray={`${share - gap} ${100 - share + gap}`}
                strokeDashoffset={-starts[index]! - gap / 2}
                transform="rotate(-90 110 110)"
                style={{
                  stroke: TONES[index],
                  opacity: active === null || active === index ? 1 : 0.3,
                }}
                className="duration-fast cursor-pointer transition-[opacity,stroke-width]"
              />
            );
          })}
        </svg>
        {focused || metric === "usd" ? (
          // Inert: a drawn reference may be focusable, and the list has it.
          <div
            aria-hidden
            inert
            className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-0.5 px-9 text-center"
          >
            <span className="text-aomi-muted type-label max-w-full truncate font-normal">
              {focused ? rowName(focused, label) : "Total"}
            </span>
            <b className="type-title font-mono font-semibold">
              {focused
                ? formatValue(shares[active!]!, "pct")
                : formatValue(total, metric, true)}
            </b>
          </div>
        ) : null}
      </div>
      <ul className="m-0 flex min-w-0 list-none flex-col p-0">
        {rows.map((row, index) => (
          <li
            key={row.id}
            {...bind(index)}
            onFocus={() => setPointed(index)}
            onBlur={() => setPointed(null)}
            data-active={active === index || undefined}
            className={cn(
              "border-aomi-border-soft grid cursor-default grid-cols-[8px_minmax(0,1fr)_auto_auto] items-center gap-2.5 border-b px-1 py-2.5 last:border-0",
              "data-[active]:bg-aomi-accent-subtle duration-fast transition-colors",
            )}
          >
            <span
              aria-hidden
              className="size-2 rounded-full"
              style={{ background: TONES[index] }}
            />
            <span className="type-row flex min-w-0 items-center gap-1.5 break-words">
              {rowName(row, label)}
            </span>
            <span className="text-aomi-muted type-meta w-12 text-right font-mono">
              {metric === "usd" ? formatValue(shares[index]!, "pct") : null}
            </span>
            <span className="type-row min-w-16 text-right font-mono font-semibold">
              {formatValue(row.value, metric, true)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
