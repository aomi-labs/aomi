"use client";

import type { ReactNode } from "react";
import {
  CheckCircleIcon,
  CircleIcon,
  CircleNotchIcon,
  MinusIcon,
  XCircleIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { Tag } from "@/ui/aomi/status-pill";
import { ToolCard } from "./tool-card";
import { asRecord, asString } from "./types";

type PlanStepStatus = keyof typeof MARK;
type PlanStep = {
  id: string;
  title: string;
  description?: string;
  status: PlanStepStatus;
  badge?: string;
};

export function planCard(source: Record<string, unknown>) {
  const title = asString(source.title)?.trim();
  if (!title || !Array.isArray(source.steps)) return null;
  const seen = new Set<string>();
  const steps = source.steps.flatMap((raw, idx): PlanStep[] => {
    const rec = asRecord(raw);
    const id = asString(rec?.id)?.trim() || `step-${idx + 1}`;
    const stepTitle = asString(rec?.label ?? rec?.title)?.trim();
    if (!rec || !stepTitle || seen.has(id)) return [];
    seen.add(id);
    const status = asString(rec.status)?.trim() ?? "";
    return [
      {
        id,
        title: stepTitle,
        description:
          asString(rec.description ?? rec.detail)?.trim() || undefined,
        status: Object.hasOwn(MARK, status)
          ? (status as PlanStepStatus)
          : "pending",
        badge: asString(rec.badge)?.trim() || undefined,
      },
    ];
  });
  return steps.length ? (
    <PlanCard
      title={title}
      description={asString(source.description)}
      steps={steps}
    />
  ) : null;
}

const MARK = {
  completed: (
    <CheckCircleIcon weight="fill" className="text-aomi-success size-5" />
  ),
  in_progress: <CircleNotchIcon className="text-aomi-fg size-5 animate-spin" />,
  failed: <XCircleIcon weight="fill" className="text-aomi-danger size-5" />,
  skipped: <MinusIcon className="text-aomi-muted size-5" />,
  pending: <CircleIcon className="text-aomi-muted size-5" />,
} satisfies Record<string, ReactNode>;

function PlanCard(data: {
  title: string;
  description?: string;
  steps: PlanStep[];
}) {
  const done = data.steps.filter((s) => s.status === "completed").length;
  const pct = Math.round((done / data.steps.length) * 100);
  return (
    <ToolCard
      data-tool-ui="present_plan"
      title={data.title}
      description={data.description}
      aside={
        <span className="text-aomi-muted tabular-nums">
          {done} of {data.steps.length}
        </span>
      }
    >
      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${data.title} progress`}
        className="bg-aomi-surface mx-5 h-1 overflow-hidden rounded-full"
      >
        <div
          className="bg-aomi-success h-full rounded-full transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
      <ol className="px-5 pb-4 pt-2">
        {data.steps.map((step) => (
          <li
            key={step.id}
            data-step-status={step.status}
            className="before:bg-aomi-border data-[step-status=completed]:before:bg-aomi-success relative flex gap-3 py-2 before:absolute before:bottom-[-0.5rem] before:left-[9px] before:top-8 before:w-0.5 last:before:hidden"
          >
            <span className="shrink-0">{MARK[step.status]}</span>
            <div className="min-w-0 flex-1">
              <span
                className={cn(
                  "type-row",
                  step.status === "skipped" && "text-aomi-muted line-through",
                )}
              >
                {step.title}
              </span>
              {step.description && (
                <p className="text-aomi-muted mt-0.5">{step.description}</p>
              )}
            </div>
            {step.badge && <Tag>{step.badge}</Tag>}
          </li>
        ))}
      </ol>
    </ToolCard>
  );
}
