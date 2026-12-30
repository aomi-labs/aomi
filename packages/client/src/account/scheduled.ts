import type { CommitState } from "../commits";
import type { Display } from "../agent/types";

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
  /** False when a script finished with nothing worth a notification. */
  notify?: boolean;
  /** The run's own transactions, and how many of them confirmed. A
   * `WorkflowRun` lists them in `transactions` instead. */
  transaction_count?: number;
  confirmed_count?: number;
};

export type ScheduledThreadView = {
  action_kind?: "instructions" | "script" | "notify" | null;
  inline_text?: string | null;
  workflow_id?: string | null;
  workflow_version?: number | null;
  /** Which of the workflow's runs it starts. */
  workflow_run?: string | null;
  inputs?: Record<string, string>;
  permission?: WorkflowPermission;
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
/** A `.ts` file is a script, a `.md` file instructions for an agent. */
export type WorkflowFile = { path: string; text: string };
/** One thing in a workflow that can be started. */
export type WorkflowEntry = {
  name: string;
  /** The path of the file it starts. */
  file: string;
  about: string;
  inputs: WorkflowInput[];
  /** What an agent starts with. The server decides this for a script. */
  packages: string[];
  /** The server decides this for a script. */
  can_trade: boolean;
};
export type Workflow = {
  id: string;
  version: number;
  name: string;
  description: string;
  /** A generic icon's name or `package:<publisher/name>`, when one was
   * picked. */
  icon?: string;
  /** A file that no run names holds code the others import. */
  files: WorkflowFile[];
  runs: WorkflowEntry[];
  updated_at: number;
};

export type WorkflowDraft = Pick<
  Workflow,
  "name" | "description" | "icon" | "files" | "runs"
> &
  ({ id?: never; version?: never } | Pick<Workflow, "id" | "version">);
export type WorkflowPermission = "read" | "ask" | "prepare" | "automatic";
export type WorkflowBinding = {
  version: number;
  /** The run to start. Defaults to `main`. */
  run?: string | null;
  inputs: Record<string, string>;
  /** Repeat the same id on a retry, so one launch or schedule is created once. */
  request_id?: string;
};
export type WorkflowSchedule = WorkflowBinding & {
  /** Signs a script's transactions without asking. Wallet inputs go in inputs. */
  automatic_signer?: string;
} & (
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
          recurring?: boolean;
        };
        trigger_at?: never;
        recurrence_seconds?: never;
        tz?: never;
      }
  );
export type WorkflowRun = ScheduledRun & {
  job_id: string;
  kind?: "instructions" | "script" | "notify" | null;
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
  /** Which of the workflow's runs was started. */
  workflow_run?: string | null;
  name: string;
  inputs: Record<string, string>;
  /** Absent for a plain scheduled run, which follows the wallet's own signing mode. */
  permission?: WorkflowPermission | null;
  source: "chat" | "manual" | "schedule";
  steps: {
    index?: number;
    label: string;
    tool: string;
    tool_call_id?: string;
    source_call_id?: string;
    display?: Display;
    status: string;
    at?: number | null;
    detail?: string | null;
  }[];
};
