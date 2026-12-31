// Workflows and schedules as the backend states them. `pnpm
// update:backend-openapi` regenerates the types from its contract.
import type { Display } from "../agent/types";
import type { components } from "../generated/backend";

type Backend = components["schemas"];

export type ScheduledRun = Backend["ScheduledRun"];
export type ScheduledThreadView = Backend["ScheduledThreadView"];
export type WorkflowInput = Backend["WorkflowInput"];
/** A `.ts` file is a script, a `.md` file instructions for an agent. */
export type WorkflowFile = Backend["WorkflowFile"];
/** One thing in a workflow that can be started. */
export type WorkflowEntry = Backend["WorkflowEntry"];
/** A file that no run names holds code the others import. */
export type Workflow = Backend["Workflow"];
export type WorkflowPermission = Backend["WorkflowPermission"];
export type WorkflowRun = Omit<Backend["WorkflowRun"], "steps"> & {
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
        condition: NonNullable<Backend["WorkflowSchedule"]["condition"]>;
        trigger_at?: never;
        recurrence_seconds?: never;
        tz?: never;
      }
  );
