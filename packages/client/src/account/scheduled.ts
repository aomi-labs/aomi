import type { Display } from "../agent/types";

export type ScheduledRun = {
  thread_id: string;
  started_at: number;
  last_active_at: number;
  status: "complete" | "failed" | "interrupted" | "processing" | "pending";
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
  condition_summary?: string | null;
  condition_program?: string | null;
  condition_recurring?: boolean | null;
  last_error?: string | null;
};

export type WorkflowInput = {
  name: string;
  type: "wallet" | "token" | "amount" | "text" | "chain" | "number";
};
export type Workflow = {
  id: string;
  version: number;
  name: string;
  description: string;
  kind: "instructions" | "script";
  body: string;
  inputs: WorkflowInput[];
  updated_at: number;
};

export type WorkflowDraft = Omit<Workflow, "id" | "version" | "updated_at"> &
  ({ id?: never; version?: never } | Pick<Workflow, "id" | "version">);
export type WorkflowBinding = {
  version: number;
  inputs: Record<string, string>;
  /** Explicit signer for automatic schedules only. Wallet inputs go in inputs. */
  wallet?: string;
  permission: "ask" | "automatic" | "read";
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
        condition: { program: string; recurring?: boolean };
        trigger_at?: never;
        recurrence_seconds?: never;
        tz?: never;
      }
  );
export type WorkflowRun = ScheduledRun & {
  job_id: string;
  parent_thread_id?: string | null;
  staged_count?: number;
  workflow_id?: string | null;
  workflow_version?: number | null;
  name: string;
  inputs: Record<string, string>;
  /** Absent for a plain scheduled run, which follows the wallet's own signing mode. */
  permission?: string | null;
  source: "chat" | "manual" | "schedule";
  steps: {
    label: string;
    tool?: string;
    display?: Display;
    status: string;
    at?: number | null;
    detail?: string | null;
  }[];
  awaiting_approval?: string[];
};
