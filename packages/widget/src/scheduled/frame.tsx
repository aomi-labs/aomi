"use client";

import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { ScheduledThreadView } from "@aomi-labs/client";
import { useAomiRuntime, useDisplayQuery } from "@aomi-labs/react";
import { useWidgetStorage } from "@/lib/widget-storage";
import { requiresDecision, running } from "./model";

export type ScheduledViewProps = {
  signedIn: boolean;
  tasks?: ScheduledThreadView[];
  fetching?: boolean;
  error?: boolean;
  workflow?: string;
  owner?: string;
  id?: string;
  run?: string;
};

export const ScheduledContext = createContext<{
  open: (id?: string, run?: string, workflow?: string) => void;
  viewer?: string;
  tasks?: ScheduledThreadView[];
  close: () => void;
  refresh: () => void;
  page: ScheduledViewProps | null;
  count?: number;
  unread: boolean;
} | null>(null);

type Selection = {
  workflow?: string;
  owner?: string;
  chat?: string;
  id?: string;
  run?: string;
};

type SyncedState = {
  owner: string;
  chat: string;
  refresh: () => void;
  tasks?: ScheduledThreadView[];
  fetching: boolean;
  error: boolean;
  count?: number;
  unread: boolean;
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
  const storage = useWidgetStorage();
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
    if (running(run)) {
      if (active) pollMs = 6_000;
      if (!requiresDecision(run)) continue;
    }
    latest = Math.max(latest, run.last_active_at);
    if (
      !task.manual &&
      task.root_thread_id === runtime.currentThreadId &&
      !reports.includes(run.thread_id)
    )
      missingId = run.thread_id;
  }
  const key = `scheduled.seen.${viewer}`;
  const unread = !active && latest > Number(storage.get(key));
  const count = data ? activeCount : undefined;
  useEffect(() => {
    if (active && latest) storage.set(key, String(latest));
  }, [active, latest, key, storage]);
  const shouldPoll =
    active || activeCount > 0 || data?.some((t) => t.manual && !t.retired);
  useEffect(() => {
    if (report || active) void refetch();
    if (!shouldPoll) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refetch();
    }, pollMs);
    return () => clearInterval(timer);
  }, [viewer, refetch, report, active, shouldPoll, pollMs]);
  // The origin chat may already be idle when the background run finishes.
  const { isRunning, refreshThread } = runtime;
  useEffect(() => {
    if (missingId && !isRunning) void refreshThread?.().catch(() => {});
  }, [missingId, dataUpdatedAt, isRunning, refreshThread]);
  useEffect(() => {
    onSync({
      refresh: refetch,
      owner: viewer,
      chat: runtime.currentThreadId,
      tasks: data,
      fetching: isFetching,
      error: isError,
      count,
      unread,
    });
  }, [
    refetch,
    viewer,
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

export function ScheduledProvider({
  viewer,
  children,
}: {
  viewer?: string;
  children: ReactNode;
}) {
  const [selection, setSelection] = useState<Selection>();
  const [synced, setSynced] = useState<SyncedState>();
  const state = viewer && synced?.owner === viewer ? synced : undefined;
  const close = useCallback(() => setSelection(undefined), []);
  const open = useCallback(
    (id?: string, run?: string, workflow?: string) => {
      setSelection(
        viewer ? { owner: viewer, chat: state?.chat, id, run, workflow } : {},
      );
    },
    [viewer, state?.chat],
  );
  const refetch = state?.refresh;
  const refresh = useCallback(() => {
    void refetch?.();
  }, [refetch]);
  // The destination is public. Task data and run links belong to one viewer.
  const page = useMemo<ScheduledViewProps | null>(() => {
    if (!selection) return null;
    if (!viewer) return { signedIn: false };
    if (selection.owner && selection.owner !== viewer) return null;
    if (selection.chat && selection.chat !== state?.chat) return null;
    return {
      signedIn: true,
      owner: viewer,
      workflow: selection.workflow,
      tasks: state?.tasks,
      fetching: state?.fetching ?? false,
      error: state?.error ?? false,
      id: selection.id,
      run: selection.run,
    };
  }, [selection, viewer, state]);
  const count = state?.count;
  const unread = state?.unread ?? false;
  const value = useMemo(
    () => ({
      open,
      close,
      refresh,
      page,
      count,
      unread,
      viewer,
      tasks: state?.tasks,
    }),
    [open, close, refresh, page, count, unread, viewer, state?.tasks],
  );
  return (
    <ScheduledContext.Provider value={value}>
      {viewer && (
        <ScheduledSync
          key={viewer}
          viewer={viewer}
          active={!!page}
          onSync={setSynced}
        />
      )}
      {children}
    </ScheduledContext.Provider>
  );
}
