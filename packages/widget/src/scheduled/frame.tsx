"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type ReactNode,
  type SetStateAction,
} from "react";
import type { ScheduledThreadView } from "@aomi-labs/client";
import { useAomiRuntime, useDisplayQuery } from "@aomi-labs/react";
import { useWidgetStorage } from "@/lib/widget-storage";
import { SidebarInset } from "@/ui/sidebar";
import { ScheduledContext } from "./cards";
import { runOutcome } from "./model";
import { ScheduledView } from "./view";

type Selection = { owner: string; chat: string; id?: string; run?: string };

type SyncedState = {
  chat: string;
  tasks?: ScheduledThreadView[];
  fetching: boolean;
  error: boolean;
  count?: number;
  unread: boolean;
};

function ScheduledSync({
  viewer,
  page,
  chatRef,
  refreshRef,
  onSync,
}: {
  viewer: string;
  page?: Selection;
  chatRef: MutableRefObject<string>;
  refreshRef: MutableRefObject<() => void>;
  onSync: Dispatch<SetStateAction<SyncedState | undefined>>;
}) {
  const runtime = useAomiRuntime();
  const storage = useWidgetStorage();
  const active =
    !!page && page.owner === viewer && page.chat === runtime.currentThreadId;
  const { data, dataUpdatedAt, isError, isFetching, refetch } = useDisplayQuery(
    {
      resource: "scheduled",
      enabled: true,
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
  const unread = !active && latest > Number(storage.get(key));
  const count = data ? activeCount : undefined;
  useEffect(() => {
    chatRef.current = runtime.currentThreadId;
    refreshRef.current = () => void refetch();
  }, [chatRef, refreshRef, runtime.currentThreadId, refetch]);
  useEffect(() => {
    if (active && latest) storage.set(key, String(latest));
  }, [active, latest, key, storage]);
  const shouldPoll = active || activeCount > 0;
  useEffect(() => {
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
  useEffect(() => {
    const next: SyncedState = {
      chat: runtime.currentThreadId,
      tasks: data,
      fetching: isFetching,
      error: isError,
      count,
      unread,
    };
    onSync((prev) =>
      prev &&
      prev.chat === next.chat &&
      prev.tasks === next.tasks &&
      prev.fetching === next.fetching &&
      prev.error === next.error &&
      prev.count === next.count &&
      prev.unread === next.unread
        ? prev
        : next,
    );
  }, [
    runtime.currentThreadId,
    data,
    isFetching,
    isError,
    count,
    unread,
    onSync,
  ]);
  return null;
}

export function ScheduledFrame({
  viewer,
  chat,
  children,
}: {
  viewer?: string;
  chat: ReactNode;
  children: ReactNode;
}) {
  const [page, setPage] = useState<Selection>();
  const [state, setState] = useState<SyncedState>();
  const chatRef = useRef("");
  const refreshRef = useRef<() => void>(() => {});
  const active =
    !!viewer && !!page && page.owner === viewer && page.chat === state?.chat;
  const close = useCallback(() => setPage(undefined), []);
  const open = useCallback(
    (id?: string, run?: string) => {
      if (viewer) setPage({ owner: viewer, chat: chatRef.current, id, run });
    },
    [viewer],
  );
  const refresh = useCallback(() => refreshRef.current(), []);
  const count = viewer ? state?.count : undefined;
  const unread = viewer ? (state?.unread ?? false) : false;
  const contextValue = useMemo(
    () => (viewer ? { open, close, refresh, active, count, unread } : null),
    [viewer, open, close, refresh, active, count, unread],
  );
  return (
    <ScheduledContext.Provider value={contextValue}>
      {viewer && (
        <ScheduledSync
          viewer={viewer}
          page={page}
          chatRef={chatRef}
          refreshRef={refreshRef}
          onSync={setState}
        />
      )}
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
            tasks={state?.tasks}
            fetching={state?.fetching ?? false}
            error={state?.error ?? false}
            id={page.id}
            run={page.run}
          />
        </SidebarInset>
      )}
    </ScheduledContext.Provider>
  );
}
