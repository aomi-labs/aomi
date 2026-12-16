"use client";

import { createContext, useContext, useEffect } from "react";
import type { SpawnedThreadCompletedEvent } from "@aomi-labs/client";
import { ReportMarkdown } from "@/thread/markdown-text";
import { AomiButton } from "@/ui/aomi/button";
import { asFiniteNumber, asString } from "@aomi-labs/client/trace";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { cadence, localTime, taskTitle } from "./model";

export const ScheduledContext = createContext<{
  open: (id?: string, run?: string) => void;
  close: () => void;
  refresh: () => void;
  active: boolean;
  count?: number;
  unread: boolean;
} | null>(null);

export function ScheduledCard({
  result,
}: {
  result: Record<string, unknown> | null;
}) {
  const scheduled = useContext(ScheduledContext);
  const id = asString(result?.cron_job_id);
  const intent = asString(result?.intent);
  const at = asFiniteNumber(result?.trigger_at);
  const watch = result?.status === "armed";
  const refresh = scheduled?.refresh;
  useEffect(() => {
    if (id) refresh?.();
  }, [id, refresh]);
  if (!id || !intent) return null;
  const frequency = watch
    ? "Watching"
    : result?.status === "spawned"
      ? "Run now"
      : cadence(asFiniteNumber(result?.recurrence_seconds));
  return (
    <ListGroup className="my-2">
      <ListRow
        title="Scheduled"
        description={taskTitle(intent)}
        trailing={
          scheduled && (
            <AomiButton onClick={() => scheduled.open(id)}>
              View in Scheduled
            </AomiButton>
          )
        }
      />
      <p className="type-meta px-5 py-3">
        {frequency}
        {at != null && ` · Next ${watch ? "check" : "run"} ${localTime(at)}`}
      </p>
    </ListGroup>
  );
}

export function ReportCard({
  report,
}: {
  report: SpawnedThreadCompletedEvent;
}) {
  const scheduled = useContext(ScheduledContext);
  return (
    <ListGroup>
      <ListRow
        title={report.completed ? "Report ready" : "Run failed"}
        trailing={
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
      />
      {report.final_text && (
        <div className="type-body break-words px-5 py-3">
          <ReportMarkdown text={report.final_text} />
        </div>
      )}
    </ListGroup>
  );
}
