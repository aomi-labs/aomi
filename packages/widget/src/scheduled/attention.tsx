"use client";

import type { Workflow, WorkflowRun } from "@aomi-labs/client";
import { CaretRightIcon } from "@/icons/ui-icons";
import { ListGroup } from "@/ui/aomi/list-group";
import { SectionHeader } from "@/ui/aomi/section-header";
import { STATES } from "@/ui/aomi/states";
import { State } from "./ledger";
import { Mark } from "./mark";
import { runState, runTitle } from "./model";
import { ReviewCaption } from "./receipt";
import { When } from "./when";

const SHOWN = 3;

/** Runs that stopped for the person, above whatever tab they came for. */
export function Attention({
  runs,
  workflow,
  open,
  all,
}: {
  runs: WorkflowRun[];
  workflow: (id?: string | null) => Workflow | undefined;
  open: (run: WorkflowRun) => void;
  all: () => void;
}) {
  if (!runs.length) return null;
  return (
    <section aria-label={STATES.toSign.label} className="flex flex-col gap-3">
      <SectionHeader
        title={STATES.toSign.label}
        count={runs.length}
        action={
          runs.length > SHOWN && (
            <button
              type="button"
              onClick={all}
              className="type-meta text-aomi-muted hover:text-aomi-fg transition-colors"
            >
              View all in Runs
            </button>
          )
        }
      />
      <ListGroup>
        {runs.slice(0, SHOWN).map((run) => (
          <button
            type="button"
            key={run.thread_id}
            onClick={() => open(run)}
            className="hover:bg-aomi-hover focus-visible:ring-aomi-ring type-meta text-aomi-muted flex w-full items-center gap-3 px-4 py-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset"
          >
            <Mark workflow={workflow(run.workflow_id)} kind={run.kind} />
            <span className="min-w-0 flex-1">
              <span className="type-row text-aomi-fg block truncate">
                {runTitle(
                  run.name,
                  run.workflow_run,
                  workflow(run.workflow_id),
                )}
              </span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5">
                <When at={run.started_at} />
                {run.transactions?.some(
                  (tx) =>
                    tx.state === "needs_signature" ||
                    tx.state === "awaiting_approval",
                ) && (
                  <>
                    <span aria-hidden className="hidden @md:inline">
                      ·
                    </span>
                    <ReviewCaption run={run} />
                  </>
                )}
              </span>
            </span>
            <State {...runState(run)} />
            <CaretRightIcon size={14} className="shrink-0" />
          </button>
        ))}
      </ListGroup>
    </section>
  );
}
