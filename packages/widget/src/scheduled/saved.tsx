"use client";

import { useState, type ReactNode } from "react";
import type { ScheduledThreadView, Workflow } from "@aomi-labs/client";
import {
  ArrowUpRightIcon,
  BinocularsIcon,
  ChatCircleIcon,
  CodeIcon,
  FileTextIcon,
  InfinityIcon,
  PencilSimpleIcon,
  PlusIcon,
  ShieldCheckIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { EmptyState } from "@/ui/aomi/empty-state";
import { ledgerTable } from "@/ui/aomi/ledger-table";
import { PillMenu } from "@/ui/aomi/pill-dropdown";
import type { Ask } from "./ask";
import { LedgerRow, ListSearch } from "./ledger";
import { Mark, MarkTile } from "./mark";
import { cadence } from "./model";

const templates = [
  {
    name: "Loop a lending position",
    hint: "Borrow, swap and resupply with a health floor.",
    kind: "Script",
    Icon: InfinityIcon,
    prompt:
      "Create a private lending loop workflow. Ask me for the market, number of cycles, collateral and minimum health factor, then test the script.",
  },
  {
    name: "Research a new token",
    hint: "Compare liquidity, holders and available routes.",
    kind: "Instructions",
    Icon: BinocularsIcon,
    prompt:
      "Create a private token research workflow with token and network inputs. Compare liquidity, holders and available routes.",
  },
  {
    name: "Protect a loan",
    hint: "Prepare a repayment from available cash.",
    kind: "Script",
    Icon: ShieldCheckIcon,
    prompt:
      "Create a lending repayment workflow using the minimum of live debt, available cash and my repayment cap. Ask which position to use.",
  },
];

export function NewWorkflow({ ask, write }: { ask: Ask; write: () => void }) {
  return (
    <PillMenu
      label="New workflow"
      align="end"
      trigger={
        <>
          <PlusIcon size={14} />
          New workflow
        </>
      }
      className="bg-aomi-action-primary text-aomi-action-ink hover:bg-aomi-action-primary-hover data-[state=open]:bg-aomi-action-primary-hover h-8 gap-1.5 font-medium"
      contentClassName="w-[280px] p-1"
      onChange={(choice) => {
        if (choice === "write") write();
        else ask(templates.find((t) => t.name === choice)?.prompt);
      }}
    >
      {(select) => {
        const row = (
          id: string,
          icon: ReactNode,
          name: string,
          hint: string,
        ) => (
          <button
            type="button"
            key={id}
            onClick={() => select(id)}
            className="aomi-menu-row type-row flex w-full items-center gap-3 px-3 py-2.5 text-left"
          >
            {icon}
            <span className="min-w-0">
              {name}
              <span className="type-meta text-aomi-muted block">{hint}</span>
            </span>
          </button>
        );
        return (
          <>
            {row(
              "agent",
              <ChatCircleIcon size={18} />,
              "Ask Aomi",
              "Describe it in chat.",
            )}
            {row(
              "write",
              <PencilSimpleIcon size={18} />,
              "Write manually",
              "Save plain-text instructions.",
            )}
            <div className="border-aomi-border-soft mt-1 border-t pt-1">
              <p className="type-meta text-aomi-muted px-3 pt-2 pb-1">
                Templates
              </p>
              {templates.map(({ name, hint, Icon }) =>
                row(name, <Icon size={18} className="shrink-0" />, name, hint),
              )}
            </div>
          </>
        );
      }}
    </PillMenu>
  );
}

function scheduleHint(tasks: ScheduledThreadView[]) {
  const [first] = tasks;
  if (!first) return "On demand";
  if (tasks.length > 1) return tasks.length + " schedules";
  return first.kind === "condition" ? "On a condition" : cadence(first);
}

function Templates({ ask }: { ask: Ask }) {
  return (
    <>
      <h3 className="type-row font-medium">Start with a template</h3>
      <div className="grid gap-3 @2xl:grid-cols-3">
        {templates.map(({ name, hint, kind, prompt, Icon }) => (
          <button
            type="button"
            key={name}
            onClick={() => ask(prompt)}
            className="border-aomi-border hover:bg-aomi-fill-hover rounded-card flex min-w-0 flex-col gap-3 border p-4 text-left"
          >
            <span className="type-meta text-aomi-muted flex w-full items-center gap-1">
              <MarkTile className="bg-aomi-accent-subtle text-aomi-accent-strong">
                <Icon size={19} />
              </MarkTile>
              <span className="ml-auto">{kind}</span>
              <ArrowUpRightIcon size={14} />
            </span>
            <span>
              <span className="type-row block font-medium">{name}</span>
              <span className="type-row text-aomi-muted mt-1 block">
                {hint}
              </span>
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

export function Saved({
  workflows,
  tasks,
  view,
  ask,
}: {
  workflows: Workflow[];
  tasks: ScheduledThreadView[];
  view: (item: Workflow) => void;
  ask: Ask;
}) {
  const [query, search] = useState("");
  if (!workflows.length) return <Templates ask={ask} />;
  const visible = workflows.filter((w) =>
    (w.name + " " + w.description)
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <h3 className="type-row shrink-0 font-medium">
          Your workflows{" "}
          <span className="text-aomi-muted ml-1">{workflows.length}</span>
        </h3>
        <ListSearch label="Search workflows" query={query} search={search} />
      </div>
      {visible.length ? (
        <div>
          <div className={cn(ledgerTable.three, ledgerTable.head)}>
            <span>Workflow</span>
            <span>Type</span>
            <span className="pr-[22px] text-right">Schedule</span>
          </div>
          {visible.map((w) => (
            <LedgerRow
              key={w.id}
              mark={<Mark workflow={w} />}
              name={w.name}
              description={
                <span className="truncate">
                  {w.description?.trim() ||
                    (w.kind === "script" ? "Runs without an agent" : w.body)}
                </span>
              }
              cells={[
                w.kind === "script" ? (
                  <>
                    <CodeIcon size={16} /> Script
                  </>
                ) : (
                  <>
                    <FileTextIcon size={16} /> Instructions
                  </>
                ),
              ]}
              end={
                <span className="hidden whitespace-nowrap @[36rem]:inline">
                  {scheduleHint(
                    tasks.filter(
                      (t) => t.workflow_id === w.id && !t.retired && !t.paused,
                    ),
                  )}
                </span>
              }
              open={() => view(w)}
            />
          ))}
        </div>
      ) : (
        <EmptyState compact title="No matching workflows" />
      )}
    </>
  );
}
