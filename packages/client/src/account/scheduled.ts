// Workflows and schedules as the backend states them. `pnpm
// update:backend-openapi` regenerates the types from its contract.
import type { Display } from "../agent/types";
import type { components } from "../generated/backend";

type Backend = components["schemas"];

type Reading = {
  /** Unix seconds. */
  at: number;
  /** What the condition read; null when it reports no value. */
  observed: string | null;
};

/** What a condition's run asked the owner to approve, and how that went. An
 * unanswered request is replaced while its condition still holds. */
export type RunRequest = {
  /** How many times it was renewed. 0 for the first. */
  updates: number;
  /** What the condition read when this request was made. */
  reading: Reading;
  /** The request this one replaced. */
  previous: (Reading & { summary: string | null }) | null;
  /** The first reading after it was answered or its condition cleared. */
  after: (Reading & { matched: boolean }) | null;
  /** When the next one comes if the condition still holds. */
  next_request_at: number | null;
  /** `schedules.renew` can replace it now. */
  can_renew: boolean;
  /** It ended, but a wallet was asked or part of it landed. */
  check_wallet: boolean;
};

/** A server from before renewals leaves `request` out. */
type Requested = { request?: RunRequest | null };

export type ScheduledRun = Backend["ScheduledRun"] & Requested;
export type ScheduledThreadView = Omit<
  Backend["ScheduledThreadView"],
  "last_run"
> & {
  last_run: ScheduledRun | null;
  /** When `last_observed` was read. A failed check moves `last_checked_at`
   * only. An older server leaves both of these out. */
  last_reading_at?: number | null;
  /** The first failed check since the last good one. */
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
export type WorkflowRun = Omit<Backend["WorkflowRun"], "steps"> &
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
