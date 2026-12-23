"use client";

import { useState, type ReactNode } from "react";
import type {
  ScheduledThreadView,
  Workflow,
  WorkflowRun,
} from "@aomi-labs/client";
import {
  ArrowUpRightIcon,
  BinocularsIcon,
  ChatCircleIcon,
  CodeIcon,
  FileTextIcon,
  FlowArrowIcon,
  InfinityIcon,
  PencilSimpleIcon,
  PlayIcon,
  PlusIcon,
  ShieldCheckIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { EmptyState } from "@/ui/aomi/empty-state";
import { ledgerTable } from "@/ui/aomi/ledger-table";
import { SectionHeader } from "@/ui/aomi/section-header";
import { PillMenu } from "@/ui/aomi/pill-dropdown";
import type { Ask } from "./ask";
import { LedgerRow, ListSearch, State } from "./ledger";
import { Mark, MarkTile } from "./mark";
import { cadence, runState } from "./model";
import { When } from "./when";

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
      onChange={(choice) => (choice === "write" ? write() : ask())}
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
    <section className="flex flex-col gap-3">
      <SectionHeader
        title="Start with a template"
        size="page"
        className="px-0"
      />
      <div className="grid gap-3 @2xl:grid-cols-3">
        {templates.map(({ name, hint, kind, prompt, Icon }) => (
          <button
            type="button"
            key={name}
            onClick={() => ask(prompt)}
            className="border-aomi-border bg-aomi-raised hover:border-aomi-muted-soft focus-visible:ring-aomi-ring rounded-card group flex min-w-0 items-center gap-3 border p-3 text-left transition-colors outline-none focus-visible:ring-2 @2xl:flex-col @2xl:items-stretch @2xl:p-4"
          >
            <span className="type-meta text-aomi-muted flex items-center gap-1">
              <MarkTile className="bg-aomi-accent-subtle text-aomi-accent-strong">
                <Icon size={19} />
              </MarkTile>
              <span className="ml-auto hidden @2xl:inline">{kind}</span>
              <ArrowUpRightIcon
                size={14}
                className="group-hover:text-aomi-fg hidden transition-colors @2xl:block"
              />
            </span>
            <span className="min-w-0">
              <span className="type-row block">{name}</span>
              <span className="type-meta text-aomi-muted mt-1 block">
                {hint}
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function Saved({
  workflows,
  tasks,
  runs,
  view,
  launch,
  ask,
}: {
  workflows: Workflow[];
  tasks: ScheduledThreadView[];
  /** Recent runs, newest first. A workflow's last run may be older. */
  runs: WorkflowRun[];
  view: (item: Workflow) => void;
  launch: (item: Workflow) => void;
  ask: Ask;
}) {
  const [query, search] = useState("");
  const visible = workflows.filter((w) =>
    (w.name + " " + w.description)
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  if (!workflows.length)
    return (
      <>
        <Templates ask={ask} />
        <EmptyState
          icon={<FlowArrowIcon />}
          title="No workflows yet"
          description="Start with a template, or describe one to Aomi."
        />
      </>
    );
  return (
    <>
      <section className="flex flex-col gap-3">
        <SectionHeader
          title="Your workflows"
          size="page"
          count={workflows.length}
          className="px-0 [&>div:first-child]:shrink-0 [&>div:last-child]:min-w-0 [&>div:last-child]:shrink"
          action={
            <ListSearch
              label="Search workflows"
              query={query}
              search={search}
            />
          }
        />
        {visible.length ? (
          <div>
            <div className={cn(ledgerTable.three, ledgerTable.head)}>
              <span>Workflow</span>
              <span>Last run</span>
              <span className="pr-[22px] text-right">Schedule</span>
            </div>
            {visible.map((w) => {
              const last = runs.find((r) => r.workflow_id === w.id && !r.test);
              const schedule = scheduleHint(
                tasks.filter(
                  (t) => t.workflow_id === w.id && !t.retired && !t.paused,
                ),
              );
              const script = w.kind === "script";
              const Kind = script ? CodeIcon : FileTextIcon;
              return (
                <LedgerRow
                  key={w.id}
                  mark={<Mark workflow={w} />}
                  name={w.name}
                  description={
                    <>
                      <Kind size={14} className="shrink-0" aria-hidden />
                      <span className="sr-only">
                        {script ? "Script" : "Instructions"}
                      </span>
                      <span className="truncate">
                        {w.description?.trim() ||
                          (script ? "Runs without an agent" : w.body)}
                      </span>
                    </>
                  }
                  detail={schedule}
                  cells={[
                    last ? (
                      <span className="flex flex-col gap-0.5">
                        <State {...runState(last)} />
                        <When at={last.started_at} />
                      </span>
                    ) : (
                      "—"
                    ),
                  ]}
                  end={
                    <>
                      <span className="hidden whitespace-nowrap @[36rem]:inline">
                        {schedule}
                      </span>
                      {last && (
                        <span className="@[36rem]:hidden">
                          <State {...runState(last)} />
                        </span>
                      )}
                    </>
                  }
                  action={{
                    label: "Run " + w.name,
                    icon: <PlayIcon />,
                    run: () => launch(w),
                  }}
                  open={() => view(w)}
                />
              );
            })}
          </div>
        ) : (
          <EmptyState compact title="No matching workflows" />
        )}
      </section>
      <Templates ask={ask} />
    </>
  );
}
