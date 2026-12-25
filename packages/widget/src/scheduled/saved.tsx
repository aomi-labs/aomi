"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import type {
  ScheduledThreadView,
  Workflow,
  WorkflowRun,
} from "@aomi-labs/client";
import {
  ArrowUpRightIcon,
  BinocularsIcon,
  CaretDownIcon,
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
import { AomiButton } from "@/ui/aomi/button";
import { EmptyState } from "@/ui/aomi/empty-state";
import { ledgerTable } from "@/ui/aomi/ledger-table";
import { PageTools } from "@/ui/aomi/page-bar";
import { SectionHeader } from "@/ui/aomi/section-header";
import { Menu } from "@/ui/aomi/menu";
import type { Ask } from "./ask";
import { LedgerRow, State } from "./ledger";
import { Mark } from "./mark";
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
    <Menu
      label="New workflow"
      align="end"
      options={[
        {
          id: "agent",
          label: "Ask Aomi",
          detail: "Describe it in chat.",
          leading: <ChatCircleIcon />,
          onSelect: () => ask(),
        },
        {
          id: "write",
          label: "Write manually",
          detail: "Save plain-text instructions.",
          leading: <PencilSimpleIcon />,
          onSelect: write,
        },
      ]}
    >
      <AomiButton variant="primary">
        <PlusIcon />
        New workflow
        <CaretDownIcon />
      </AomiButton>
    </Menu>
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
      <SectionHeader title="Start with a template" size="page" />
      <div className="grid gap-3 @2xl:grid-cols-3">
        {templates.map(({ name, hint, kind, prompt, Icon }) => (
          <button
            type="button"
            key={name}
            onClick={() => ask(prompt)}
            className="border-aomi-border bg-aomi-raised hover:border-aomi-muted-soft focus-visible:ring-aomi-ring rounded-card group flex min-w-0 items-center gap-3 border p-3 text-left transition-colors outline-none focus-visible:ring-2 @2xl:flex-col @2xl:items-stretch @2xl:p-4"
          >
            <span className="type-meta text-aomi-muted flex items-center gap-1">
              <span className="bg-aomi-accent-subtle text-aomi-accent-strong rounded-control grid size-8 shrink-0 place-items-center">
                <Icon size={18} />
              </span>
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
  tools,
}: {
  workflows: Workflow[];
  tasks: ScheduledThreadView[];
  /** Recent runs, newest first. A workflow's last run may be older. */
  runs: WorkflowRun[];
  view: (item: Workflow) => void;
  launch: (item: Workflow) => void;
  ask: Ask;
  /** The end of the page's tab line. */
  tools: HTMLElement | null;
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
      {tools &&
        createPortal(
          <PageTools
            search={{ label: "Search workflows", query, onChange: search }}
          />,
          tools,
        )}
      <section className="flex flex-col gap-3">
        <SectionHeader
          title="Your workflows"
          size="page"
          count={workflows.length}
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
                      <span className="flex flex-col items-start gap-0.5">
                        <State {...runState(last)} />
                        <When at={last.started_at} />
                      </span>
                    ) : (
                      "–"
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
