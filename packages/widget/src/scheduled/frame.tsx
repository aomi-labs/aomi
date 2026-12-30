"use client";

import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { runActive, type ScheduledThreadView } from "@aomi-labs/client";
import { useAomiRuntime, useDisplayQuery } from "@aomi-labs/react";
import { useAomi } from "@/account/transport";
import { useFrameNavigation, type WorkflowsTab } from "@/frame/navigation";
import { useWidgetStorage } from "@/lib/widget-storage";
import { useRunNotifications } from "./notifications";

export const ScheduledContext = createContext<{
  viewer?: string;
  /** The account is still being restored, so `viewer` is not final. */
  restoring: boolean;
  tasks?: ScheduledThreadView[];
  fetching: boolean;
  error: boolean;
  count?: number;
  /** Reports that arrived since Workflows was last open. */
  unread: number;
  refresh: () => void;
} | null>(null);

type SyncedState = {
  owner: string;
  refresh: () => void;
  tasks?: ScheduledThreadView[];
  fetching: boolean;
  error: boolean;
  count?: number;
  /** Reports that arrived since Workflows was last open. */
  unread: number;
};

function ScheduledSync({
  viewer,
  active,
  onSync,
}: {
  viewer: string;
  active: boolean;
  onSync: (state: SyncedState) => void;
}) {
  const runtime = useAomiRuntime();
  const { workflows } = useAomi();
  const storage = useWidgetStorage();
  const open = useOpenWorkflows();
  const {
    data,
    dataUpdatedAt,
    isError,
    isFetching,
    isFetchedAfterMount,
    refetch,
  } = useDisplayQuery({
    resource: "scheduled",
    enabled: true,
    staleTime: 0,
    fetcher: (signal) => workflows.schedules.list({ signal }),
  });
  const reports = useMemo(
    () =>
      runtime.events
        .filter((event) => event.type === "spawned_thread_completed")
        .map((event) => event.child_thread_id),
    [runtime.events],
  );
  const report = reports.at(-1);
  // A chat can edit or cancel a schedule without rendering a link.
  const mutation = runtime.events.findLast(
    (event) =>
      (event.type === "tool_complete" ||
        (event.type === "message" && event.tool_result)) &&
      /^(save_schedule|manage_schedule)$/.test(
        event.tool_name?.split("::").at(-1) ?? "",
      ),
  )?.event_id;
  useEffect(() => {
    if (mutation) void refetch();
  }, [mutation, refetch]);
  let activeCount = 0;
  let pollMs = 30_000;
  let latest = 0;
  let unread = 0;
  const key = `scheduled.seen.${viewer}`;
  const seen = Number(storage.get(key));
  const notify = useRunNotifications(
    viewer,
    isFetchedAfterMount ? data : undefined,
    open,
  );
  let outstanding = false;
  let missingId: string | undefined;
  for (const task of data ?? []) {
    if (!task.manual && !task.retired && !task.paused) {
      activeCount++;
      // Only poll faster near a due report in the open conversation.
      if (
        task.root_thread_id === runtime.currentThreadId &&
        (task.next_run_at == null ||
          task.next_run_at * 1000 <= dataUpdatedAt + 30_000)
      )
        pollMs = 6_000;
    }
    const run = task.last_run;
    if (!run) continue;
    if (
      !task.manual &&
      (runActive(run) ||
        run.status === "needs_signature" ||
        run.status === "awaiting_approval" ||
        run.status === "review")
    )
      outstanding = true;
    if (runActive(run)) {
      if (active) pollMs = 6_000;
      continue;
    }
    latest = Math.max(latest, run.last_active_at);
    if (!active && run.last_active_at > seen) unread++;
    if (
      !task.manual &&
      task.root_thread_id === runtime.currentThreadId &&
      !reports.includes(run.thread_id)
    )
      missingId = run.thread_id;
  }
  const count = data ? activeCount : undefined;
  useEffect(() => {
    if (active && latest) storage.set(key, String(latest));
  }, [active, latest, key, storage]);
  // A finished one-time schedule still owes the outcome of its transactions.
  const shouldPoll =
    active ||
    activeCount > 0 ||
    (notify && outstanding) ||
    data?.some((t) => t.manual && !t.retired);
  useEffect(() => {
    if (report || active) void refetch();
    if (!shouldPoll) return;
    const timer = setInterval(() => {
      if (!document.hidden || notify) void refetch();
    }, pollMs);
    return () => clearInterval(timer);
  }, [viewer, refetch, report, active, shouldPoll, pollMs, notify]);
  // The origin chat may already be idle when the background run finishes.
  const { isRunning, refreshThread } = runtime;
  useEffect(() => {
    if (missingId && !isRunning) void refreshThread?.().catch(() => {});
  }, [missingId, dataUpdatedAt, isRunning, refreshThread]);
  useEffect(() => {
    onSync({
      refresh: refetch,
      owner: viewer,
      tasks: data,
      fetching: isFetching,
      error: isError,
      count,
      unread,
    });
  }, [refetch, viewer, data, isFetching, isError, count, unread, onSync]);
  return null;
}

/** Opens a Workflows tab, or one workflow, schedule or run on it. */
export function useOpenWorkflows() {
  const { navigate } = useFrameNavigation();
  return useCallback(
    (tab: WorkflowsTab, id?: string) =>
      navigate({ name: "workflows", tab, id }),
    [navigate],
  );
}

/** Schedules belong to one viewer; a change of account drops the last ones. */
export function ScheduledProvider({
  viewer,
  restoring = false,
  children,
}: {
  viewer?: string;
  restoring?: boolean;
  children: ReactNode;
}) {
  const { page } = useFrameNavigation();
  const [synced, setSynced] = useState<SyncedState>();
  const state = viewer && synced?.owner === viewer ? synced : undefined;
  const refetch = state?.refresh;
  const refresh = useCallback(() => {
    void refetch?.();
  }, [refetch]);
  const value = useMemo(
    () => ({
      viewer,
      restoring,
      refresh,
      tasks: state?.tasks,
      fetching: state?.fetching ?? false,
      error: state?.error ?? false,
      count: state?.count,
      unread: state?.unread ?? 0,
    }),
    [viewer, restoring, refresh, state],
  );
  return (
    <ScheduledContext.Provider value={value}>
      {viewer && (
        <ScheduledSync
          key={viewer}
          viewer={viewer}
          active={page.name === "workflows"}
          onSync={setSynced}
        />
      )}
      {children}
    </ScheduledContext.Provider>
  );
}
