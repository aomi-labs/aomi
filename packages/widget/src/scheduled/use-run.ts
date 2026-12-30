import { useEffect, useRef, useState } from "react";
import { AomiError, type WorkflowRun } from "@aomi-labs/client";
import { useAomi } from "@/account/transport";

/** The job id comes back before the worker starts. Follow the first owned
 * occurrence by thread from then on, including after a reconnect. */
export function useRun(id: string, initial?: WorkflowRun, launched = false) {
  const { runs } = useAomi().workflows;
  const [snapshot, setSnapshot] = useState<WorkflowRun>();
  const [failed, setFailed] = useState(false);
  const [missing, setMissing] = useState(false);
  const [attempt, retry] = useState(0);
  const [opening, setOpening] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  // The list omits the script's return data. Refresh even a completed run once
  // on open. The receipt is then the authoritative snapshot for this sheet.
  const run = snapshot ?? initial;
  const target = useRef(initial?.thread_id ?? id);
  async function prepare() {
    if (!run || run.status !== "review" || opening) return;
    setOpening(true);
    setUnavailable(false);
    try {
      await runs.prepare(run.thread_id);
      setSnapshot({
        ...run,
        status: "processing",
        preparing_at: Math.floor(Date.now() / 1000),
        summary: null,
      });
    } catch {
      const current = await runs.get(run.thread_id).catch(() => null);
      if (current && current.status !== "review") setSnapshot(current);
      else setUnavailable(true);
    } finally {
      setOpening(false);
      retry((v) => v + 1);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function follow() {
      try {
        const options = { signal, launched };
        for await (const next of runs.follow(target.current, options)) {
          if (signal.aborted) return;
          target.current = next.thread_id;
          setSnapshot(next);
        }
      } catch (error) {
        if (signal.aborted) return;
        const gone =
          error instanceof AomiError && error.code === "workflow_run_not_found";
        if (gone && !launched) setMissing(true);
        else setFailed(true);
      }
    }
    void follow();
    return () => controller.abort();
  }, [runs, attempt, launched]);
  return {
    run,
    live: run
      ? run.status === "processing" && !run.transactions?.length
      : !missing,
    failed,
    missing: missing && !run,
    prepare,
    unavailable,
    opening,
    retry: () => {
      setFailed(false);
      retry((v) => v + 1);
    },
  };
}
