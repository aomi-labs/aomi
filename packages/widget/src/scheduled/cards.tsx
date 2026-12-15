"use client";

import { useWidgetStorage } from "@/lib/widget-storage";
import { createContext, useContext, useEffect } from "react";
import type { SpawnedThreadCompletedEvent } from "@aomi-labs/client";
import { AomiButton } from "@/ui/aomi/button";
import { ToolCard } from "@/thread/tool-ui/tool-card";
import { asFiniteNumber, asString } from "@/thread/tool-ui/types";

export const ScheduledContext = createContext<{
  open: (id?: string, run?: string) => void;
  close: () => void;
  refresh?: () => void;
  active: boolean;
  count?: number;
  unread: boolean;
} | null>(null);

export function localTime(seconds: number) {
  return new Date(seconds * 1000).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

export function cadence(seconds?: number | null) {
  if (!seconds) return "Once";
  for (const [unit, scale] of [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
    ["second", 1],
  ] as const) {
    if (seconds % scale === 0)
      return seconds === scale
        ? `Every ${unit}`
        : `Every ${seconds / scale} ${unit}s`;
  }
}

export function ScheduledCard({ result }: { result: Record<string, unknown> }) {
  const scheduled = useContext(ScheduledContext);
  const id = asString(result.cron_job_id);
  const intent = asString(result.intent);
  const at = asFiniteNumber(result.trigger_at);
  const watch = result.status === "armed";
  const storage = useWidgetStorage();
  const refresh = scheduled?.refresh;
  useEffect(() => {
    if (watch && id) storage.set(`scheduled.watch.${id}`, "1");
  }, [watch, id, storage]);
  useEffect(() => {
    if (id && refresh) refresh();
  }, [id, refresh]);
  if (!id || !intent) return null;
  const frequency = watch
    ? "Watching"
    : result.status === "spawned"
      ? "Run now"
      : cadence(asFiniteNumber(result.recurrence_seconds));
  return (
    <ToolCard
      title="Scheduled"
      description={<span className="line-clamp-2">{intent}</span>}
      footer={
        scheduled && (
          <AomiButton onClick={() => scheduled.open(id)}>
            View in Scheduled
          </AomiButton>
        )
      }
    >
      <p className="px-5 pb-4">
        {frequency}
        {at != null && ` · Next ${watch ? "check" : "run"} ${localTime(at)}`}
      </p>
    </ToolCard>
  );
}

export function ReportCard({
  report,
}: {
  report: SpawnedThreadCompletedEvent;
}) {
  const scheduled = useContext(ScheduledContext);
  return (
    <ToolCard
      title={report.completed ? "Report ready" : "Run failed"}
      footer={
        scheduled && (
          <AomiButton
            onClick={() =>
              scheduled.open(report.cron_job_id, report.child_thread_id)
            }
          >
            Open report
          </AomiButton>
        )
      }
    >
      {report.final_text && (
        <p className="mb-4 line-clamp-3 whitespace-pre-wrap break-words px-5">
          {report.final_text}
        </p>
      )}
    </ToolCard>
  );
}
