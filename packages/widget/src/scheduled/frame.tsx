"use client";

import { useEffect, useState, useRef, useMemo, type ReactNode } from "react";
import { useAomiRuntime, useDisplayQuery } from "@aomi-labs/react";
import { useWidgetStorage } from "@/lib/widget-storage";
import { SidebarInset } from "@/ui/sidebar";
import { ScheduledContext } from "./cards";
import { ScheduledView } from "./view";

type Selection = { id?: string; run?: string };

export function ScheduledFrame({
  viewer,
  sidebar,
  children,
}: {
  viewer?: string;
  sidebar: ReactNode;
  children: ReactNode;
}) {
  const runtime = useAomiRuntime();
  const storage = useWidgetStorage();
  const [page, setPage] = useState<
    Selection & { owner: string; chat: string }
  >();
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
  // Older account responses don't distinguish watches from one-off jobs.
  const tasks = useMemo(
    () =>
      !active
        ? (data ?? [])
        : (data ?? []).map((task) =>
            !task.kind && storage.get(`scheduled.watch.${task.id}`)
              ? { ...task, kind: "condition" as const }
              : task,
          ),
    [data, storage, active],
  );
  const latest = tasks.reduce(
    (time, { last_run: run }) =>
      run && ["complete", "failed", "interrupted"].includes(run.status)
        ? Math.max(time, run.last_active_at)
        : time,
    0,
  );
  const key = `scheduled.seen.${viewer}`;
  useEffect(() => {
    if (active && latest) storage.set(key, String(latest));
  }, [active, latest, key, storage]);
  const reports = useMemo(
    () =>
      new Set(
        runtime.events.flatMap((event) =>
          event.type === "spawned_thread_completed"
            ? [event.child_thread_id]
            : [],
        ),
      ),
    [runtime.events],
  );
  const report = Array.from(reports).at(-1);
  useEffect(() => {
    if (!viewer) return;
    if (report || active) void refetch();
    const timer = setInterval(() => {
      if (!document.hidden) void refetch();
    }, 30000);
    return () => clearInterval(timer);
  }, [viewer, refetch, report, active]);
  // The origin chat may already be idle when the background run finishes.
  const missing = tasks.find(
    (task) =>
      task.root_thread_id === runtime.currentThreadId &&
      task.last_run &&
      ["complete", "failed", "interrupted"].includes(task.last_run.status) &&
      !reports.has(task.last_run.thread_id),
  );
  const missingId = missing?.last_run?.thread_id;
  const syncAttempt = useRef<string>("");
  useEffect(() => {
    const attempt = `${missingId}:${dataUpdatedAt}`;
    if (
      !missingId ||
      syncAttempt.current === attempt ||
      runtime.isRunning ||
      !runtime.refreshThread
    )
      return;
    syncAttempt.current = attempt;
    void runtime.refreshThread().catch(() => {}); // Retry on the next schedule refresh.
  }, [missingId, dataUpdatedAt, runtime]);
  const close = () => setPage(undefined);
  const open = (id?: string, run?: string) => {
    if (viewer)
      setPage({ owner: viewer, chat: runtime.currentThreadId, id, run });
  };
  const refresh = useMemo(() => () => void refetch(), [refetch]);
  return (
    <ScheduledContext.Provider
      value={
        viewer
          ? {
              open,
              close,
              refresh,
              active,
              count: data?.filter((task) => !task.retired && !task.paused)
                .length,
              unread: !active && latest > Number(storage.get(key)),
            }
          : null
      }
    >
      {sidebar}
      <SidebarInset
        className={
          active ? "hidden" : "@container relative flex min-h-0 flex-col"
        }
      >
        {children}
      </SidebarInset>
      {active && (
        <SidebarInset className="@container min-h-0 min-w-0">
          <ScheduledView
            tasks={tasks}
            loading={!data && !isError}
            fetching={isFetching}
            error={isError}
            reload={refetch}
            id={page.id}
            run={page.run}
            open={open}
            close={close}
          />
        </SidebarInset>
      )}
    </ScheduledContext.Provider>
  );
}
