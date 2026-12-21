import type { CommitState } from "../commits";
import type { Display } from "../agent/types";
import { readEventStream } from "../internal/event-stream";
import { AccountGraphApiError, AccountGraphTransport } from "./graph";

export type ScheduledRun = {
  thread_id: string;
  started_at: number;
  last_active_at: number;
  status:
    | "complete"
    | "failed"
    | "interrupted"
    | "processing"
    | "pending"
    | "review"
    | "superseded"
    | "partial"
    | "expired"
    | "rejected"
    | "confirmed"
    | "needs_signature"
    | "awaiting_approval"
    | "confirming";
  preparing_at?: number | null;
  summary: string | null;
};

export type ScheduledThreadView = {
  action_kind?: "instructions" | "script" | "notify" | null;
  inline_text?: string | null;
  workflow_id?: string | null;
  workflow_version?: number | null;
  inputs?: Record<string, string>;
  permission?: string;
  manual?: boolean;
  id: string;
  user_id: string;
  root_thread_id: string;
  agent_id: number | null;
  intent: string;
  trigger_at: number;
  recurrence_seconds: number | null;
  last_run_at: number | null;
  created_at: number;
  updated_at: number;
  retired: "completed" | "expired" | "dead_lettered" | null;
  paused: boolean;
  next_run_at: number | null;
  last_run: ScheduledRun | null;
  kind: "cron" | "condition";
  /** The condition in plain words. Older schedules have none. */
  condition_summary?: string | null;
  condition_program?: string | null;
  condition_packages?: string[];
  condition_recurring?: boolean | null;
  last_checked_at?: number | null;
  /** What the last check read, for example "4.32 USDC". */
  last_observed?: string | null;
  last_error?: string | null;
};

export type WorkflowInput = {
  name: string;
  type:
    | "wallet"
    | "token"
    | "amount"
    | "text"
    | "chain"
    | "number"
    | "choice"
    | "split";
  role?: "source" | "recipient" | "read";
  asset?: string | { input: string };
  max?: { balanceOf: { input: string } };
  options?: string[];
  total?: { input: string };
};
export type Workflow = {
  id: string;
  version: number;
  name: string;
  description: string;
  kind: "instructions" | "script";
  intent?: "report" | "transaction";
  body: string;
  inputs: WorkflowInput[];
  packages?: string[];
  digests?: Record<string, string>;
  updated_at: number;
};

export type WorkflowDraft = Omit<
  Workflow,
  "id" | "version" | "updated_at" | "digests"
> &
  ({ id?: never; version?: never } | Pick<Workflow, "id" | "version">);
export type WorkflowBinding = {
  version: number;
  inputs: Record<string, string>;
  /** Explicit signer for automatic schedules only. Wallet inputs go in inputs. */
  wallet?: string;
  permission: "ask" | "automatic" | "read";
  /** Repeat the same id on a retry, so one launch or schedule is created once. */
  request_id?: string;
};
export type WorkflowSchedule = WorkflowBinding &
  (
    | {
        trigger_at: number;
        recurrence_seconds?: number;
        tz?: string;
        condition?: never;
      }
    | {
        condition: {
          program: string;
          summary: string;
          packages?: string[];
          recurring?: boolean;
        };
        trigger_at?: never;
        recurrence_seconds?: never;
        tz?: never;
      }
  );
export type WorkflowRun = ScheduledRun & {
  job_id: string;
  kind?: Workflow["kind"] | "notify" | null;
  /** The prior batch ended before any wallet or submission attempt. */
  can_prepare_again?: boolean;
  transactions?: {
    ref: string;
    batch: string;
    chain: string;
    family: "evm" | "svm";
    signer: string;
    state: CommitState;
    version: number;
    expires_at: number;
  }[];
  parent_thread_id?: string | null;
  /** A script's bounded return value, available on the single-run endpoint. */
  data?: unknown;
  test?: boolean;
  test_result?: {
    outcome:
      | "completed_without_staging"
      | "simulation_passed"
      | "simulation_blocked"
      | "failed";
    /** Blocks or slots observed by the simulator on this path. */
    pinned?: (
      | { chain_id: number; block: number }
      | { cluster: string; slot: number }
    )[];
  } | null;
  workflow_id?: string | null;
  workflow_version?: number | null;
  name: string;
  inputs: Record<string, string>;
  /** Absent for a plain scheduled run, which follows the wallet's own signing mode. */
  permission?: string | null;
  source: "chat" | "manual" | "schedule";
  steps: {
    index?: number;
    label: string;
    tool?: string;
    tool_call_id?: string;
    source_call_id?: string;
    display?: Display;
    status: string;
    at?: number | null;
    detail?: string | null;
  }[];
};

/** The account's saved workflows, their schedules and their runs. */
export class WorkflowTransport extends AccountGraphTransport {
  listWorkflows(signal?: AbortSignal) {
    return this.request<{ workflows: Workflow[]; runs: WorkflowRun[] }>(
      "/api/account/workflows",
      { signal },
    );
  }

  saveWorkflow(draft: WorkflowDraft) {
    return this.request<Workflow>("/api/account/workflows", {
      method: "POST",
      body: JSON.stringify(draft),
    });
  }

  removeWorkflow(id: string, version: number) {
    return this.request<{ removed: true }>(
      `/api/account/workflows/${encodeURIComponent(id)}?version=${encodeURIComponent(version)}`,
      { method: "DELETE" },
    );
  }

  workflowBalance(wallet: string, asset: string, signal?: AbortSignal) {
    const query = new URLSearchParams({ wallet, asset });
    return this.request<{ balance: string; decimals: number }>(
      `/api/account/workflows/balance?${query}`,
      { signal },
    );
  }

  getWorkflowRun(id: string, signal?: AbortSignal) {
    return this.request<{ run: WorkflowRun | null }>(
      `/api/account/workflows/runs/${encodeURIComponent(id)}`,
      { signal },
    );
  }

  prepareWorkflowRun(threadId: string) {
    return this.request<{ id: string }>(
      `/api/account/workflows/runs/${encodeURIComponent(threadId)}/prepare`,
      { method: "POST" },
    );
  }

  async streamWorkflowRun(
    threadId: string,
    signal: AbortSignal,
    onStep: (step: WorkflowRun["steps"][number]) => void,
  ) {
    const response = await this.transport(
      "GET",
      `/api/account/workflows/runs/${encodeURIComponent(threadId)}/activity`,
      { headers: { accept: "text/event-stream" }, signal },
    );
    if (!response.ok)
      throw new AccountGraphApiError(
        response.status,
        undefined,
        "Activity unavailable",
      );
    await readEventStream(response, signal, (event, data) => {
      if (
        event === "step" &&
        data &&
        typeof data === "object" &&
        "index" in data &&
        Number.isSafeInteger(data.index)
      )
        onStep(data as WorkflowRun["steps"][number]);
    });
  }

  runWorkflow(id: string, binding: WorkflowBinding & { test?: boolean }) {
    return this.request<{ id: string }>(
      `/api/account/workflows/${encodeURIComponent(id)}/run`,
      { method: "POST", body: JSON.stringify(binding) },
    );
  }

  scheduleWorkflow(id: string, schedule: WorkflowSchedule) {
    return this.request<{ id: string }>(
      `/api/account/workflows/${encodeURIComponent(id)}/schedule`,
      { method: "POST", body: JSON.stringify(schedule) },
    );
  }

  pauseScheduled(id: string, paused: boolean) {
    return this.request<{ paused: boolean }>(
      `/api/account/scheduled-intents/${encodeURIComponent(id)}/pause`,
      { method: "POST", body: JSON.stringify({ paused }) },
    );
  }

  listScheduled(signal?: AbortSignal) {
    return this.request<{ scheduled_threads: ScheduledThreadView[] }>(
      "/api/account/scheduled-intents",
      { signal },
    );
  }

  getScheduled(id: string, signal?: AbortSignal) {
    return this.request<ScheduledThreadView>(
      `/api/account/scheduled-intents/${encodeURIComponent(id)}`,
      { signal },
    );
  }

  listScheduledRuns(id: string, signal?: AbortSignal) {
    return this.request<{ runs: ScheduledRun[] }>(
      `/api/account/scheduled-intents/${encodeURIComponent(id)}/runs`,
      { signal },
    );
  }

  deleteScheduled(id: string) {
    return this.request<{ deleted: boolean }>(
      `/api/account/scheduled-intents/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
  }
}
