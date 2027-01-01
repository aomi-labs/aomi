import type {
  ScheduleSaved,
  ScheduledRun,
  ScheduledThreadView,
  Workflow,
  WorkflowBinding,
  WorkflowDraft,
  WorkflowRun,
  WorkflowSchedule,
} from "../account/scheduled";
import {
  accountRequest,
  AccountGraphApiError,
  type RequestResponse,
} from "../account/graph";
import { AomiError } from "../api-error";
import { readEventStream } from "../internal/event-stream";
import { sleep } from "../internal/sleep";

type Opts = { signal?: AbortSignal };
type Step = WorkflowRun["steps"][number];

const WORKFLOWS = "/v1/account/workflows";
const SCHEDULES = "/v1/account/schedules";
const at = (base: string, id: string) => `${base}/${encodeURIComponent(id)}`;

/** Work is moving on its own. A run that waits for the person is not. */
export const runActive = ({ status }: Pick<ScheduledRun, "status">) =>
  status === "processing" || status === "pending" || status === "confirming";

/** The run's transactions wait for a signature or an approval. */
export const runNeedsDecision = ({ status }: Pick<ScheduledRun, "status">) =>
  status === "needs_signature" || status === "awaiting_approval";

const working = (run: WorkflowRun) =>
  run.status === "processing" && !run.transactions?.length;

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

/** The run with its streamed steps. Commits can appear before the worker
 * flushes its receipt: completed steps stay until the durable ones arrive. */
function withSteps(run: WorkflowRun, streamed: Step[]): WorkflowRun {
  const steps = working(run)
    ? streamed
    : run.transactions?.length && !run.steps.length
      ? streamed.filter((step) => step.status !== "running")
      : [];
  return steps.length ? { ...run, steps } : run;
}

/** `aomi.workflows.runs`: receipts, by job id or thread id. */
export class AomiWorkflowRuns {
  constructor(private readonly transport: RequestResponse) {}

  async get(id: string, options: Opts = {}): Promise<WorkflowRun | null> {
    const { run } = await accountRequest<{ run: WorkflowRun | null }>(
      this.transport,
      at(`${WORKFLOWS}/runs`, id),
      options,
    );
    return run;
  }

  /** Prepare the transactions of a run in `review` again. */
  prepare(threadId: string): Promise<{ id: string }> {
    return accountRequest(
      this.transport,
      `${at(`${WORKFLOWS}/runs`, threadId)}/prepare`,
      { method: "POST" },
    );
  }

  /**
   * Snapshots of one run, with its live steps merged in, until the run is final
   * or `signal` aborts. `launched`: `run()` just returned the id, so wait up to
   * 45 s for the first receipt; otherwise a missing run throws. A run that
   * waits for the person, or whose transactions expired, can still change and
   * is followed slowly: break out to stop there. Throws after 4 failed reads
   * in a row.
   */
  async *follow(
    id: string,
    { signal, launched }: Opts & { launched?: boolean } = {},
  ): AsyncGenerator<WorkflowRun> {
    const stop = new AbortController();
    const ended = AbortSignal.any([stop.signal, ...(signal ? [signal] : [])]);
    let wake = () => {};
    ended.addEventListener("abort", () => wake());
    const started = Date.now();
    let target = id;
    let failures = 0;
    let latest: WorkflowRun | undefined;
    let steps: Step[] = [];
    let changed = false;
    let stream: AbortController | undefined;
    try {
      while (!ended.aborted) {
        let delay = 1200;
        let run: WorkflowRun | null | undefined;
        try {
          run = await this.get(target, { signal: ended });
          failures = 0;
        } catch (error) {
          if (ended.aborted) return;
          if (++failures >= 4) throw error;
        }
        if (run) {
          // A schedule's job id names a newer run later. Stay on this one.
          target = run.thread_id;
          latest = run;
          const live =
            working(run) &&
            (run.kind === "script" || run.kind === "instructions") &&
            run.source !== "chat";
          if (live && !stream) {
            stream = new AbortController();
            void this.stream(
              target,
              AbortSignal.any([ended, stream.signal]),
              (step) => {
                steps = mergeStep(steps, step);
                changed = true;
                wake();
              },
            );
          } else if (!live) {
            stream?.abort();
            stream = undefined;
          }
          changed = false;
          yield withSteps(run, steps);
          // Another tab can answer a waiting run, and a transaction found late
          // can settle an expired one.
          if (run.status === "review" || run.status === "expired")
            delay = 15_000;
          else if (!runActive(run) && !runNeedsDecision(run)) return;
          else if (!working(run)) delay = 3_000;
        } else if (run === null) {
          const waited = Date.now() - started;
          if (!launched || waited > 45_000)
            throw new AomiError(
              "workflow_run_not_found",
              launched
                ? "The workflow run did not start in time"
                : `No workflow run ${id}`,
            );
          delay = waited > 4_000 ? 1_500 : 300;
        }
        const next = Date.now() + delay;
        while (!ended.aborted) {
          const left = next - Date.now();
          if (left <= 0) break;
          if (changed && latest) {
            changed = false;
            yield withSteps(latest, steps);
            continue;
          }
          let timer: ReturnType<typeof setTimeout>;
          await new Promise<void>((resolve) => {
            wake = resolve;
            timer = setTimeout(resolve, left);
          });
          clearTimeout(timer!);
        }
      }
    } finally {
      stop.abort();
    }
  }

  /** Reconnects until aborted: a time limit or lag on the server closes the
   * stream normally, and the receipt reads go on meanwhile. */
  private async stream(
    threadId: string,
    signal: AbortSignal,
    onStep: (step: Step) => void,
  ) {
    while (!signal.aborted) {
      try {
        const response = await this.transport(
          "GET",
          `${at(`${WORKFLOWS}/runs`, threadId)}/activity`,
          { headers: { accept: "text/event-stream" }, signal },
        );
        if (!response.ok) {
          await response.body?.cancel();
          throw new AccountGraphApiError(
            response.status,
            undefined,
            "Activity unavailable",
          );
        }
        await readEventStream(response, signal, (event, data) => {
          const index = (data as Step | null)?.index;
          if (event === "step" && Number.isSafeInteger(index))
            onStep(data as Step);
        });
      } catch {
        // The next receipt read reports a real failure.
      }
      await sleep(1_500, signal);
    }
  }
}

/** Bind the action to the displayed run. Never fall back to the latest request. */
async function requestAction(
  transport: RequestResponse,
  id: string,
  runId: string,
  action: "renew" | "dismiss",
): Promise<{ id: string }> {
  for (const part of [id, runId]) {
    if (
      typeof part !== "string" ||
      !part.trim() ||
      part === "." ||
      part === ".."
    )
      throw new TypeError("Schedule and run IDs are required");
  }
  const requests = `${at(SCHEDULES, id)}/requests`;
  return accountRequest(transport, `${at(requests, runId)}/${action}`, {
    method: "POST",
  });
}

/** `aomi.workflows.schedules`: workflows that start on their own. */
export class AomiWorkflowSchedules {
  constructor(private readonly transport: RequestResponse) {}

  async list(options: Opts = {}): Promise<ScheduledThreadView[]> {
    const { scheduled_threads } = await accountRequest<{
      scheduled_threads: ScheduledThreadView[];
    }>(this.transport, SCHEDULES, options);
    return scheduled_threads;
  }

  get(id: string, options: Opts = {}): Promise<ScheduledThreadView> {
    return accountRequest(this.transport, at(SCHEDULES, id), options);
  }

  async runs(id: string, options: Opts = {}): Promise<ScheduledRun[]> {
    const { runs } = await accountRequest<{ runs: ScheduledRun[] }>(
      this.transport,
      `${at(SCHEDULES, id)}/runs`,
      options,
    );
    return runs;
  }

  /** Pass schedule_id and schedule_version together to edit in place.
   * `automatic_signer` signs without asking and needs a Portal session. */
  create(
    workflowId: string,
    schedule: WorkflowSchedule,
  ): Promise<ScheduleSaved> {
    return accountRequest(
      this.transport,
      `${at(WORKFLOWS, workflowId)}/schedule`,
      { method: "POST", body: JSON.stringify(schedule) },
    );
  }

  pause(id: string): Promise<void> {
    return this.setPaused(id, true);
  }

  resume(id: string): Promise<void> {
    return this.setPaused(id, false);
  }

  /** Check the condition now and replace a request that expired or failed.
   * Returns the run to show: a new one, or the old one when its condition no
   * longer holds. Takes up to about 15 s. */
  renew(id: string, runId: string): Promise<{ id: string }> {
    return requestAction(this.transport, id, runId, "renew");
  }

  /** Reject a request that already expired or failed. */
  dismiss(id: string, runId: string): Promise<{ id: string }> {
    return requestAction(this.transport, id, runId, "dismiss");
  }

  remove(id: string): Promise<{ deleted: boolean }> {
    return accountRequest(this.transport, at(SCHEDULES, id), {
      method: "DELETE",
    });
  }

  private async setPaused(id: string, paused: boolean) {
    await accountRequest(this.transport, `${at(SCHEDULES, id)}/pause`, {
      method: "POST",
      body: JSON.stringify({ paused }),
    });
  }
}

/** `aomi.workflows`: the account's saved workflows, their runs and schedules. */
export class AomiWorkflows {
  readonly runs: AomiWorkflowRuns;
  readonly schedules: AomiWorkflowSchedules;

  constructor(private readonly transport: RequestResponse) {
    this.runs = new AomiWorkflowRuns(transport);
    this.schedules = new AomiWorkflowSchedules(transport);
  }

  /** Filter before the server limits the list and its recent runs. */
  list({ workflowId, signal }: Opts & { workflowId?: string } = {}): Promise<{
    workflows: Workflow[];
    runs: WorkflowRun[];
  }> {
    const query =
      workflowId === undefined
        ? ""
        : `?workflow_id=${encodeURIComponent(workflowId)}`;
    return accountRequest(this.transport, WORKFLOWS + query, { signal });
  }

  /** Create a workflow, or replace the `version` the draft was edited from. */
  save(draft: WorkflowDraft): Promise<Workflow> {
    return accountRequest(this.transport, WORKFLOWS, {
      method: "POST",
      body: JSON.stringify(draft),
    });
  }

  remove(id: string, version: number): Promise<{ removed: true }> {
    return accountRequest(
      this.transport,
      `${at(WORKFLOWS, id)}?version=${encodeURIComponent(version)}`,
      { method: "DELETE" },
    );
  }

  /** What `wallet` holds of `asset`, for a balance-limited amount input. */
  balance(
    wallet: string,
    asset: string,
    options: Opts = {},
  ): Promise<{ balance: string; decimals: number }> {
    return accountRequest(
      this.transport,
      `${WORKFLOWS}/balance?${new URLSearchParams({ wallet, asset })}`,
      options,
    );
  }

  /** Start a run. The id is a job id: `runs.follow(id, { launched: true })`. */
  run(
    id: string,
    binding: WorkflowBinding & { test?: boolean },
  ): Promise<{ id: string }> {
    return accountRequest(this.transport, `${at(WORKFLOWS, id)}/run`, {
      method: "POST",
      body: JSON.stringify(binding),
    });
  }
}
