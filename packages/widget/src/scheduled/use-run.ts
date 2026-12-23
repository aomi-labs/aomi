import { useEffect, useRef, useState } from "react";
import { useAomiRuntime } from "@aomi-labs/react";
import type { WorkflowRun } from "@aomi-labs/client";
import { requiresDecision, running } from "./model";

type Step = WorkflowRun["steps"][number];

function mergeStep(steps: Step[], step: Step): Step[] {
  const match = steps.find((s) =>
    step.tool_call_id
      ? s.tool_call_id === step.tool_call_id
      : s.index === step.index,
  );
  if (match && match.status !== "running") return steps;
  return match
    ? steps.map((s) => (s === match ? { ...step, index: match.index } : s))
    : [...steps, step].sort((a, b) => a.index! - b.index!);
}

const working = (run: WorkflowRun) =>
  run.status === "processing" && !run.transactions?.length;

/** The job id comes back before the worker starts. Follow the first owned
 * occurrence by thread from then on, including after a reconnect. */
export function useRun(id: string, initial?: WorkflowRun, launching = false) {
  const { account } = useAomiRuntime();
  const [snapshot, setSnapshot] = useState<WorkflowRun>();
  const [steps, setSteps] = useState<Step[]>([]);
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
      await account.prepareWorkflowRun(run.thread_id);
      setSnapshot({
        ...run,
        status: "processing",
        preparing_at: Math.floor(Date.now() / 1000),
        summary: null,
      });
    } catch {
      const current = await account
        .getWorkflowRun(run.thread_id)
        .catch(() => null);
      if (current?.run && current.run.status !== "review")
        setSnapshot(current.run);
      else setUnavailable(true);
    } finally {
      setOpening(false);
      retry((v) => v + 1);
    }
  }
  const live = run ? working(run) : !missing;
  const thread = run?.thread_id;
  const streamable =
    !failed &&
    live &&
    (run?.kind === "script" || run?.kind === "instructions") &&
    run.source !== "chat";
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    const started = Date.now();
    async function read() {
      if (signal.aborted) return;
      let delay = 1200;
      try {
        const { run: next } = await account.getWorkflowRun(
          target.current,
          signal,
        );
        if (signal.aborted) return;
        failures = 0;
        if (!next) {
          if (!launching) return setMissing(true);
          if (Date.now() - started > 45000) return setFailed(true);
          delay = Date.now() - started > 4000 ? 1500 : 300;
        } else {
          target.current = next.thread_id;
          setSnapshot(next);
          // A waiting run may be opened in another tab or superseded by a
          // more recent occurrence while this sheet remains open.
          // A transaction found late can still settle an expired run.
          if (next.status === "review" || next.status === "expired")
            delay = 15000;
          else if (!running(next) && !requiresDecision(next)) return;
          else if (!working(next)) delay = 3000;
        }
      } catch {
        if (signal.aborted) return;
        if (++failures >= 4) return setFailed(true);
      }
      timer = setTimeout(read, delay);
    }
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [account, attempt, launching]);
  useEffect(() => {
    if (!streamable || !thread) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    const listen = async () => {
      try {
        await account.streamWorkflowRun(thread, signal, (step) => {
          if (!signal.aborted) setSteps((s) => mergeStep(s, step));
        });
      } catch {
        // The owner-scoped receipt poll keeps working while SSE reconnects.
      }
      // A server-side time limit or lag closes the stream normally.
      if (!signal.aborted) timer = setTimeout(listen, 1500);
    };
    void listen();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [account, thread, streamable]);
  // Commits can appear before the worker flushes its receipt. Keep the
  // completed activity visible until the durable steps replace the stream.
  const activity = live
    ? steps
    : run?.transactions?.length && !run.steps.length
      ? steps.filter((step) => step.status !== "running")
      : [];
  return {
    run: run && activity.length ? { ...run, steps: activity } : run,
    live,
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
