"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { formatCount } from "@/lib/format";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";

/**
 * Small bars for one number over time. Pointing at a bar, or tapping it, says
 * how much and when. A null value is a time without a reading.
 */
export function Spark({
  label,
  values,
  at,
  format = formatCount,
  height = 28,
  className,
}: {
  /** What the bars say, for someone who cannot see them. */
  label: string;
  values: readonly (number | null)[];
  /** When a bar was, e.g. "3 h ago". */
  at: (index: number) => string;
  format?: (value: number) => string;
  height?: number;
  className?: string;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const max = Math.max(...values.map((value) => value ?? 0), 0) || 1;
  const value = picked === null ? undefined : values[picked];
  return (
    <span
      role="img"
      aria-label={label}
      className={cn("relative block", className)}
      onPointerLeave={() => setPicked(null)}
    >
      <span className="flex items-end gap-0.5" style={{ height }}>
        {values.map((bar, index) => (
          <span
            key={index}
            onPointerEnter={() => setPicked(index)}
            onPointerDown={() => setPicked(index)}
            className="flex h-full min-w-0 flex-1 items-end"
          >
            <span
              className={cn(
                "duration-slow ease-aomi block min-h-[1.5px] w-full origin-bottom rounded-t-[2px] transition-[scale,background-color] motion-reduce:transition-none starting:scale-y-0",
                !bar
                  ? "bg-aomi-border"
                  : index === picked
                    ? "bg-aomi-accent"
                    : "bg-aomi-accent/60",
              )}
              style={{ height: `${((bar ?? 0) / max) * 100}%` }}
            />
          </span>
        ))}
      </span>
      {picked !== null && value !== undefined ? (
        <Tooltip open>
          <TooltipTrigger asChild>
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0"
              style={{ left: `${((picked + 0.5) / values.length) * 100}%` }}
            />
          </TooltipTrigger>
          {/* It follows the pointer from bar to bar. */}
          <TooltipContent
            side="top"
            sideOffset={6}
            updatePositionStrategy="always"
            className="pointer-events-none"
          >
            <span className="font-medium tabular-nums">
              {value === null ? "No reading" : format(value)}
            </span>{" "}
            · {at(picked)}
          </TooltipContent>
        </Tooltip>
      ) : null}
    </span>
  );
}
