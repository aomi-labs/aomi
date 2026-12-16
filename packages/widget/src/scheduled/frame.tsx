"use client";

import { useEffect, useState, useMemo, type ReactNode } from "react";
import { useAomiRuntime, useDisplayQuery } from "@aomi-labs/react";
import { useWidgetStorage } from "@/lib/widget-storage";
import { SidebarInset } from "@/ui/sidebar";
import { ScheduledContext } from "./cards";
import { runOutcome } from "./model";
import { ScheduledView } from "./view";

type Selection = { owner: string; chat: string; id?: string; run?: string };

export function ScheduledFrame({
  viewer,
  chat,
  children,
}: {
  viewer?: string;
  chat: ReactNode;
  children: ReactNode;
}) {
  const runtime = useAomiRuntime();
  const storage = useWidgetStorage();
  const [page, setPage] = useState<Selection>();
  const active =
    !!page && page.owner === viewer && page.chat === runtime.currentThreadId;
  const { data, dataUpdatedAt, isError, isFetching, refetch } = useDisplayQuery(
    {
      resource: "scheduled",
      enabled: !!viewer,
      staleTime: 0,
      fetcher: async (signal) =>
        (await runtime.account.listScheduled(signal)).scheduled_threads,
    },
  );
  const reports = useMemo(
    () =>
      runtime.events
        .filter((event) => event.type === "spawned_thread_completed")
        .map((event) => event.child_thread_id),
    [runtime.events],
  );
  const report = reports.at(-1);
  let activeCount = 0;
  let latest = 0;
  let missingId: string | undefined;
  for (const task of data ?? []) {
    if (!task.retired && !task.paused) activeCount++;
    const run = task.last_run;
    if (!run || !runOutcome(run)) continue;
    latest = Math.max(latest, run.last_active_at);
    if (
      task.root_thread_id === runtime.currentThreadId &&
      !reports.includes(run.thread_id)
    )
      missingId = run.thread_id;
  }
  const key = `scheduled.seen.${viewer}`;
  useEffect(() => {
    if (active && latest) storage.set(key, String(latest));
  }, [active, latest, key, storage]);
  const shouldPoll = active || activeCount > 0;
  useEffect(() => {
    if (!viewer) return;
    if (report || active) void refetch();
    if (!shouldPoll) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refetch();
    }, 30000);
    return () => clearInterval(timer);
  }, [viewer, refetch, report, active, shouldPoll]);
  // The origin chat may already be idle when the background run finishes.
  const { isRunning, refreshThread } = runtime;
  useEffect(() => {
    if (missingId && !isRunning) void refreshThread?.().catch(() => {});
  }, [missingId, dataUpdatedAt, isRunning, refreshThread]);
  const close = () => setPage(undefined);
  const open = (id?: string, run?: string) => {
    if (viewer)
      setPage({ owner: viewer, chat: runtime.currentThreadId, id, run });
  };
  return (
    <ScheduledContext.Provider
      value={
        viewer
          ? {
              open,
              close,
              refresh: refetch,
              active,
              count: data ? activeCount : undefined,
              unread: !active && latest > Number(storage.get(key)),
            }
          : null
      }
    >
      {children}
      <SidebarInset
        className={
          active ? "hidden" : "@container relative flex min-h-0 flex-col"
        }
      >
        {chat}
      </SidebarInset>
      {active && (
        <SidebarInset className="@container min-h-0 min-w-0">
          <ScheduledView
            tasks={data}
            fetching={isFetching}
            error={isError}
            id={page.id}
            run={page.run}
          />
        </SidebarInset>
      )}
    </ScheduledContext.Provider>
  );
}
