import { cn } from "@aomi-labs/widget";
import { EmptyState } from "@aomi-labs/widget/controls";
import { ClockCounterClockwiseIcon } from "@aomi-labs/widget/icons";

import type { BuildSession } from "@/features/build/contracts";
import { JOURNEY_STAGES } from "@/features/build/contracts";
import { disambiguateSessionTitles } from "@/features/build/storage/session-title";

type SessionHistoryProps = {
  sessions: BuildSession[];
  activeSessionId: string | null;
  onSelect: (id: string) => void;
  onNewSession: () => void;
  className?: string;
};

function statusLabel(status: BuildSession["status"]) {
  if (status === "healthy") return "Ready";
  if (status === "failed") return "Failed";
  if (status === "running") return "In progress";
  return "Queued";
}

function statusTone(status: BuildSession["status"]) {
  if (status === "healthy") return "bg-aomi-success-tint text-aomi-success";
  if (status === "failed") return "bg-aomi-danger-tint text-aomi-danger";
  if (status === "running") return "bg-aomi-warning-tint text-aomi-warning";
  return "bg-aomi-surface-2 text-aomi-muted";
}

function stageLabel(stageId: BuildSession["stageId"]) {
  return JOURNEY_STAGES.find((s) => s.id === stageId)?.title ?? stageId;
}

/**
 * Thin in-page session list — product labels, not API enums.
 */
export function SessionHistory({
  sessions,
  activeSessionId,
  onSelect,
  onNewSession,
  className,
}: SessionHistoryProps) {
  const visible = disambiguateSessionTitles(sessions.slice(0, 12));

  return (
    <div className={cn("flex h-full flex-col gap-2", className)}>
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="text-aomi-muted flex items-center gap-1.5 type-meta font-medium">
          <ClockCounterClockwiseIcon className="text-aomi-muted size-3.5" />
          Recent
        </div>
        <button
          type="button"
          onClick={onNewSession}
          className="text-aomi-muted hover:text-aomi-fg type-label transition-colors"
        >
          New
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
        {sessions.length === 0 ? (
          <EmptyState
            compact
            title="No builds yet"
            description="Describe a package to start."
          />
        ) : null}
        {visible.map((session) => (
          <button
            key={session.id}
            type="button"
            onClick={() => onSelect(session.id)}
            className={cn(
              "panel-row w-full text-left",
              activeSessionId === session.id && "border-aomi-muted-soft bg-aomi-accent-subtle",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-aomi-fg truncate type-meta">
                {session.title}
              </p>
              <span
                className={cn(
                  "shrink-0 rounded-full px-1.5 py-0.5 type-label",
                  statusTone(session.status),
                )}
              >
                {statusLabel(session.status)}
              </span>
            </div>
            <p className="text-aomi-muted mt-0.5 type-label">
              {stageLabel(session.stageId)} · {session.updatedAt}
            </p>
          </button>
        ))}
      </div>
    </div>
  );
}
