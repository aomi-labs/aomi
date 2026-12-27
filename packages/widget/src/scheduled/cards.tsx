"use client";

import { useContext, useEffect } from "react";
import type { SpawnedThreadCompletedEvent } from "@aomi-labs/client";
import { AomiButton } from "@/ui/aomi/button";
import { asString } from "@aomi-labs/client/trace";
import { ListGroup, ListRow } from "@/ui/aomi/list-group";
import { ScheduledContext, useOpenWorkflows } from "./frame";
import { TextMessagePartProvider } from "@assistant-ui/react";
import { MarkdownText } from "@/thread/markdown-text";
import { STATES } from "@/ui/aomi/states";
import { State } from "./ledger";

export function ScheduledCard({
  result,
}: {
  result: Record<string, unknown> | null;
}) {
  const scheduled = useContext(ScheduledContext);
  const open = useOpenWorkflows();
  const id = asString(result?.cron_job_id);
  const intent = asString(result?.intent);
  const refresh = scheduled?.refresh;
  useEffect(() => {
    if (id) refresh?.();
  }, [id, refresh]);
  if (!id || !intent) return null;
  return (
    <ListGroup className="my-2">
      <ListRow
        title="Run now"
        description={intent}
        trailing={
          scheduled && (
            <AomiButton onClick={() => open("schedules", id)}>
              View in Scheduled
            </AomiButton>
          )
        }
      />
    </ListGroup>
  );
}

export function ReportCard({
  report,
}: {
  report: SpawnedThreadCompletedEvent;
}) {
  const scheduled = useContext(ScheduledContext);
  const open = useOpenWorkflows();
  return (
    <ListGroup>
      <ListRow
        title="Report"
        trailing={
          <span className="flex items-center gap-3">
            <State {...(report.completed ? STATES.done : STATES.failed)} />
            {scheduled && (
              <AomiButton onClick={() => open("runs", report.child_thread_id)}>
                Open report
              </AomiButton>
            )}
          </span>
        }
      />
      {report.final_text && (
        <div className="type-row min-w-0 px-5 py-3 break-words">
          <TextMessagePartProvider text={report.final_text}>
            <MarkdownText reply replyTools={[]} />
          </TextMessagePartProvider>
        </div>
      )}
    </ListGroup>
  );
}
