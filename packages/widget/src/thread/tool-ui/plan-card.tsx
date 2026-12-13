"use client";

import { cn } from "@/lib/cn";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import type { FC } from "react";
import {
  CheckCircleIcon,
  CircleIcon,
  CircleNotchIcon,
  ListChecksIcon,
  MinusIcon,
  XCircleIcon,
} from "@/icons/ui-icons";
import {
  asRecord,
  asString,
  parseToolArgsRecord,
  parseToolResultRecord,
  type ParseResult,
  type ToolUiRendererProps,
} from "./types";

export type PlanStepStatus =
  | "pending"
  | "in_progress"
  | "completed"
  | "failed"
  | "skipped";

export type PlanStepItem = {
  id: string;
  title: string;
  description?: string;
  status: PlanStepStatus;
  badge?: string;
};

export type PlanCardData = {
  title: string;
  description?: string;
  steps: PlanStepItem[];
};

const VALID_STATUSES = new Set<PlanStepStatus>([
  "pending",
  "in_progress",
  "completed",
  "failed",
  "skipped",
]);

export function parsePresentPlan(
  part: ToolCallMessagePart,
): ParseResult<PlanCardData> {
  if (part.isError) return { success: false };
  const source = parseToolResultRecord(part) ?? parseToolArgsRecord(part);
  if (!source) return { success: false };

  const title = asString(source.title)?.trim();
  const rawSteps = Array.isArray(source.steps) ? source.steps : null;
  if (!title || !rawSteps || rawSteps.length === 0) return { success: false };

  const steps: PlanStepItem[] = [];
  const seen = new Set<string>();
  for (let idx = 0; idx < rawSteps.length; idx++) {
    const rec = asRecord(rawSteps[idx]);
    if (!rec) continue;
    const id = asString(rec.id)?.trim() || `step-${idx + 1}`;
    const stepTitle = asString(rec.title)?.trim();
    const rawStatus = asString(rec.status)?.trim() as PlanStepStatus | undefined;
    if (!stepTitle || seen.has(id)) continue;
    seen.add(id);
    steps.push({
      id,
      title: stepTitle,
      description: asString(rec.description)?.trim() || undefined,
      status:
        rawStatus && VALID_STATUSES.has(rawStatus) ? rawStatus : "pending",
      badge: asString(rec.badge)?.trim() || undefined,
    });
  }
  if (steps.length === 0) return { success: false };

  return {
    success: true,
    data: {
      title,
      description: asString(source.description)?.trim() || undefined,
      steps,
    },
  };
}

export const PlanCard: FC<ToolUiRendererProps<PlanCardData>> = ({ data }) => {
  const completedCount = data.steps.filter(
    (s) => s.status === "completed",
  ).length;
  const pct = Math.round((completedCount / data.steps.length) * 100);

  return (
    <div
      data-tier="1b-read"
      data-tool-ui="present_plan"
      className="aui-plan-card my-2 overflow-hidden rounded-card border border-aomi-border bg-aomi-surface"
    >
      <div className="border-b border-aomi-border bg-aomi-raised px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <ListChecksIcon className="size-4 shrink-0 text-aomi-muted" />
            <span className="truncate font-medium text-aomi-fg type-row">
              {data.title}
            </span>
          </div>
          <span className="shrink-0 tabular-nums text-aomi-muted type-meta">
            {completedCount} of {data.steps.length}
          </span>
        </div>
        {data.description ? (
          <p className="mt-0.5 text-aomi-muted type-meta">{data.description}</p>
        ) : null}
        <div
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`${data.title} progress`}
          className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-aomi-surface"
        >
          <div
            className="h-full rounded-full bg-aomi-fg transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <ol className="divide-y divide-aomi-border/60">
        {data.steps.map((step) => (
          <li
            key={step.id}
            data-step-status={step.status}
            className="flex items-start gap-2.5 px-3.5 py-2.5"
          >
            <span className="mt-0.5 shrink-0">
              {step.status === "completed" ? (
                <CheckCircleIcon className="size-4 text-aomi-success" />
              ) : step.status === "in_progress" ? (
                <CircleNotchIcon className="size-4 animate-spin text-aomi-fg" />
              ) : step.status === "failed" ? (
                <XCircleIcon className="size-4 text-aomi-danger" />
              ) : step.status === "skipped" ? (
                <MinusIcon className="size-4 text-aomi-muted" />
              ) : (
                <CircleIcon className="size-4 text-aomi-muted" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "font-medium type-meta",
                    step.status === "skipped"
                      ? "text-aomi-muted line-through"
                      : "text-aomi-fg",
                  )}
                >
                  {step.title}
                </span>
                {step.badge ? (
                  <span className="rounded-full border border-aomi-border bg-aomi-raised px-2 py-0.5 text-[10px] font-medium text-aomi-muted">
                    {step.badge}
                  </span>
                ) : null}
              </div>
              {step.description ? (
                <p className="mt-0.5 text-aomi-muted text-[11px]">
                  {step.description}
                </p>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
};
