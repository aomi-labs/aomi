"use client";

import { useState } from "react";
import { type ScheduledThreadView, type Workflow } from "@aomi-labs/client";
import {
  ArrowUpRightIcon,
  CaretRightIcon,
  ChatCircleIcon,
  CodeIcon,
  FileTextIcon,
  LockSimpleIcon,
  MagnifyingGlassIcon,
  PencilSimpleIcon,
  PlusIcon,
  XIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { fieldClass } from "@/ui/aomi/form-field";
import { ledgerTable } from "@/ui/aomi/ledger-table";
import { PillMenu } from "@/ui/aomi/pill-dropdown";
import { type Ask } from "./ask";
import { Instructions } from "./inputs";
import { Mark } from "./mark";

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
      contentClassName="w-[254px] p-1"
      onChange={(choice) => (choice === "agent" ? ask() : write())}
    >
      {(select) => (
        <>
          {[
            {
              id: "agent",
              icon: <ChatCircleIcon size={18} />,
              name: "Ask Aomi",
              hint: "Describe it in chat.",
            },
            {
              id: "write",
              icon: <PencilSimpleIcon size={18} />,
              name: "Write manually",
              hint: "Save plain-text instructions.",
            },
          ].map((o) => (
            <button
              type="button"
              key={o.id}
              onClick={() => select(o.id)}
              className="aomi-menu-row type-row flex w-full items-center gap-3 p-3 text-left"
            >
              {o.icon}
              <span>
                {o.name}
                <span className="type-meta text-aomi-muted block">
                  {o.hint}
                </span>
              </span>
            </button>
          ))}
        </>
      )}
    </PillMenu>
  );
}

const examples = [
  [
    "Loop a lending position",
    "Borrow, swap and resupply with a health floor.",
    "Script",
    "Create a private lending loop workflow. Ask me for the market, number of cycles, collateral and minimum health factor, then test the script.",
  ],
  [
    "Research a new token",
    "Compare liquidity, holders and available routes.",
    "Instructions",
    "Create a private token research workflow with token and network inputs. Compare liquidity, holders and available routes.",
  ],
  [
    "Protect a loan",
    "Prepare a repayment from available cash.",
    "Script",
    "Create a lending repayment workflow using the minimum of live debt, available cash and my repayment cap. Ask which position to use.",
  ],
];

function scheduleHint(tasks: ScheduledThreadView[]) {
  if (!tasks.length) return "On demand";
  const first = tasks[0];
  if (
    tasks.length === 1 &&
    first.recurrence_seconds === 86400 &&
    first.next_run_at
  )
    return (
      "Daily · " +
      new Date(first.next_run_at * 1000).toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
      })
    );
  return tasks.length === 1 ? "1 schedule" : tasks.length + " schedules";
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
  const [query, search] = useState<string | null>(null);
  const visible = workflows.filter((w) =>
    (w.name + " " + w.description)
      .toLowerCase()
      .includes(query?.trim().toLowerCase() ?? ""),
  );
  return (
    <>
      <h3 className="type-row font-medium">Start with a template</h3>
      <div className="grid gap-3 @2xl:grid-cols-3">
        {examples.map(([name, desc, kind, prompt]) => (
          <button
            type="button"
            key={name}
            onClick={() => ask(prompt)}
            className="border-aomi-border hover:bg-aomi-fill-hover rounded-card flex min-w-0 flex-col gap-3 border p-4 text-left"
          >
            <span className="type-meta text-aomi-muted flex w-full items-center gap-1">
              <Mark name={name} accent />
              <span className="ml-auto">{kind}</span>
              <ArrowUpRightIcon size={14} />
            </span>
            <span>
              <span className="type-row block font-medium">{name}</span>
              <span className="type-row text-aomi-muted mt-1 block">
                {desc}
              </span>
            </span>
          </button>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <h3 className="type-row shrink-0 font-medium">
          Your workflows{" "}
          <span className="text-aomi-muted ml-1">{workflows.length}</span>
        </h3>
        <ListSearch label="Search workflows" query={query} search={search} />
      </div>
      <div className="-mt-2">
        {visible.map((w) => (
          <button
            type="button"
            key={w.id}
            className={cn(
              ledgerTable.row,
              "text-aomi-fg type-row flex w-full items-center gap-3 px-1",
            )}
            onClick={() => view(w)}
          >
            <Mark name={w.name} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{w.name}</span>
              <span className="text-aomi-muted block truncate">
                {w.description?.trim() ||
                  (w.kind === "script" ? "Runs without an agent" : w.body)}
              </span>
            </span>
            <span className="text-aomi-muted hidden w-28 items-center gap-2 @2xl:flex">
              {w.kind === "script" ? (
                <>
                  <CodeIcon size={16} />
                  Script
                </>
              ) : (
                <>
                  <FileTextIcon size={16} />
                  Instructions
                </>
              )}
            </span>
            <span className="text-aomi-muted hidden w-24 items-center gap-2 @3xl:flex">
              <LockSimpleIcon size={15} />
              Private
            </span>
            <span className="text-aomi-muted hidden w-32 text-right @lg:block">
              {scheduleHint(
                tasks.filter(
                  (t) => t.workflow_id === w.id && !t.retired && !t.paused,
                ),
              )}
            </span>
            <CaretRightIcon size={14} />
          </button>
        ))}
        {!visible.length && (
          <p className="type-row text-aomi-muted font-normal">
            {workflows.length
              ? "No matching workflows."
              : "Create your first workflow or choose a template to get started."}
          </p>
        )}
      </div>
    </>
  );
}

export function ListSearch({
  label,
  query,
  search,
}: {
  label: string;
  query: string | null;
  search: (q: string | null) => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-1">
      {query !== null && (
        <input
          className={cn(fieldClass, "h-8 max-w-48")}
          aria-label={label}
          autoFocus
          placeholder={label}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      )}
      <AomiButton
        size="icon"
        aria-label={query === null ? label : "Clear search"}
        onClick={() => search(query === null ? "" : null)}
      >
        {query === null ? <MagnifyingGlassIcon /> : <XIcon />}
      </AomiButton>
    </div>
  );
}
