"use client";
import { useEffect } from "react";
import { useAomiRuntime, useDisplayQuery } from "@aomi-labs/react";
export function useWorkflows(viewer?: string, active = false, runId?: string) {
  const { account } = useAomiRuntime();
  const result = useDisplayQuery({
    resource: "scheduled",
    parameters: ["workflows", viewer],
    enabled: !!viewer,
    staleTime: 0,
    fetcher: (signal) => account.listWorkflows(signal),
  });
  const { refetch, data } = result;
  const running = data?.runs.some(
    (run) => run.status === "processing" || run.status === "pending",
  );
  useEffect(() => {
    if (!active || !viewer) return;
    const timer = setInterval(
      () => {
        if (!document.hidden) void refetch();
      },
      running ? 3000 : 15000,
    );
    return () => clearInterval(timer);
  }, [active, viewer, refetch, running]);

  const receipt = runId
    ? data?.runs.find((r) => r.thread_id === runId || r.job_id === runId)
    : undefined;
  const found = !!receipt;
  const waiting =
    receipt?.status === "processing" || receipt?.status === "pending";
  useEffect(() => {
    if (!viewer || !runId || (found && !waiting)) return;
    // The job id may arrive in the chat before the first receipt exists.
    let tries = 0;
    const timer = setInterval(() => {
      if (document.hidden) return;
      if (!found && ++tries >= 15) clearInterval(timer);
      void refetch();
    }, 3000);
    return () => clearInterval(timer);
  }, [viewer, runId, refetch, waiting, found]);
  return { ...result, receipt };
}
