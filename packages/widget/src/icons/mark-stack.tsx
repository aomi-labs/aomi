import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Only overlapping logos need separators. Count visible marks, not assets. */
export function MarkStack({
  marks,
  limit = 3,
  expanded,
}: {
  marks: readonly ReactNode[];
  limit?: number;
  /** The network trigger spreads its stack when open. */
  expanded?: boolean;
}) {
  if (marks.length < 2) return marks[0] ?? null;

  return (
    <span className="inline-flex shrink-0 items-center pl-0.5">
      {marks.slice(0, limit).map((mark, index) => (
        <span
          key={index}
          className={cn(
            "bg-aomi-surface-2 ring-aomi-raised text-aomi-fg relative flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full ring-2",
            expanded !== undefined &&
              "duration-slow ease-aomi transition-[margin] motion-reduce:transition-none",
            index > 0 && (expanded ? "ml-px" : "-ml-[3px]"),
          )}
        >
          {mark}
        </span>
      ))}
      {marks.length > limit ? (
        <span className="bg-aomi-surface-2 ring-aomi-raised text-aomi-muted type-label relative -ml-[3px] flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 tabular-nums leading-none ring-2">
          +{marks.length - limit}
        </span>
      ) : null}
    </span>
  );
}
