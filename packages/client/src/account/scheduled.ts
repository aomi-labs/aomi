// Workflows and schedules as the backend states them. `pnpm
// update:backend-openapi` regenerates the types from its contract.
import type { Display } from "../agent/types";
import type { components } from "../generated/backend";

type Backend = components["schemas"];

export type AomiNotifications = Backend["Notifications"];
export type AomiNotificationChannel = Backend["NotificationChannel"];
export type AomiSubscription = Backend["Subscription"];
export type ScheduleSaved = Backend["ScheduleSaved"];
export type RunRequest = Backend["RunRequest"];

/** Older servers omit the renewal and reading fields. */
type Requested = { request?: RunRequest | null };
export type ScheduledRun = Omit<Backend["ScheduledRun"], "request"> & Requested;
export type ScheduledThreadView = Omit<
  Backend["ScheduledThreadView"],
  "last_run" | "last_reading_at" | "unreadable_since"
> & {
  last_run: ScheduledRun | null;
  last_reading_at?: number | null;
  unreadable_since?: number | null;
};
export type WorkflowInput = Backend["WorkflowInput"];
/** A `.ts` file is a script, a `.md` file instructions for an agent. */
export type WorkflowFile = Backend["WorkflowFile"];
/** One thing in a workflow that can be started. */
export type WorkflowEntry = Backend["WorkflowEntry"];
/** A file that no run names holds code the others import. */
export type Workflow = Backend["Workflow"];
export type WorkflowPermission = Backend["WorkflowPermission"];
export type WorkflowRun = Omit<Backend["WorkflowRun"], "steps" | "request"> &
  Requested & {
    steps: (Omit<Backend["WorkflowStep"], "display"> & {
      display?: Display | null;
    })[];
  };

// The backend takes one body for a run and a schedule, and checks which
// fields go together. These state it.
export type WorkflowDraft = Pick<
  Workflow,
  "name" | "description" | "icon" | "files" | "runs"
> &
  ({ id?: never; version?: never } | Pick<Workflow, "id" | "version">);
export type WorkflowBinding = Pick<
  Backend["WorkflowBinding"],
  "version" | "run" | "request_id"
> & { inputs: Record<string, string> };
export type WorkflowSchedule = WorkflowBinding &
  (
    | { schedule_id?: never; schedule_version?: never }
    | { schedule_id: string; schedule_version: number }
  ) & {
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
        condition: NonNullable<Backend["WorkflowSchedule"]["condition"]>;
        trigger_at?: never;
        recurrence_seconds?: never;
        tz?: never;
      }
  );
