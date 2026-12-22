import { cn } from "@aomi-labs/widget";
import {
  CheckIcon,
  CircleIcon,
  CircleNotchIcon,
} from "@aomi-labs/widget/icons";

import {
  STREAM_STAGE_LABELS,
  type BuildStreamEvent,
} from "@/features/build/contracts";

type BuildStreamTimelineProps = {
  events: BuildStreamEvent[];
  compact?: boolean;
};

export function BuildStreamTimeline({
  events,
  compact,
}: BuildStreamTimelineProps) {
  return (
    <div
      className={cn(
        "border-aomi-border bg-aomi-raised rounded-card border",
        compact ? "p-3" : "p-4",
      )}
    >
      {!compact ? (
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-aomi-muted type-meta font-medium">Progress</p>
        </div>
      ) : null}
      <ol className={cn("space-y-3", compact && "space-y-2.5")}>
        {events.map((event) => (
          <li key={event.stage} className="flex gap-3">
            <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
              {event.status === "done" ? (
                <CheckIcon className="text-aomi-success size-3.5" />
              ) : event.status === "active" ? (
                <CircleNotchIcon className="text-aomi-accent-strong size-3.5 animate-spin" />
              ) : (
                <CircleIcon className="text-aomi-muted size-3" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-aomi-fg type-meta font-medium">
                  {STREAM_STAGE_LABELS[event.stage]}
                </span>
                {event.status === "active" ? (
                  <span className="text-aomi-accent-strong type-label">Running</span>
                ) : null}
                {event.time ? (
                  <span className="text-aomi-muted type-label font-mono">{event.time}</span>
                ) : null}
              </div>
              <p className="text-aomi-muted mt-0.5 type-meta">{event.message}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
