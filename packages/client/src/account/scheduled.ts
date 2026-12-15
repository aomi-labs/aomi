export type ScheduledRun = {
  thread_id: string;
  started_at: number;
  last_active_at: number;
  status: "complete" | "failed" | "interrupted" | "processing" | "pending";
  summary: string | null;
};

export type ScheduledThreadView = {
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
  kind?: "cron" | "condition";
  condition_summary?: string | null;
};
