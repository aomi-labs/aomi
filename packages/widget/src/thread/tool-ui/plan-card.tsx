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
  parseToolPayload,
  type ParseResult,
  type ToolUiRendererProps,
} from "./types";

type PlanStepStatus =
  | "pending"
  | "in_progress"
  | "completed"
  | "failed"
  | "skipped";

type PlanStepItem = {
  id: string;
  title: string;
  description?: string;
  status: PlanStepStatus;
  badge?: string;
};

type PlanCardData = {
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

export function parseSteps(rawSteps: unknown[]) {
  const steps: PlanStepItem[] = [];
  const seen = new Set<string>();
  for (let idx = 0; idx < rawSteps.length; idx++) {
    const rec = asRecord(rawSteps[idx]);
    if (!rec) continue;
    const id = asString(rec.id)?.trim() || `step-${idx + 1}`;
    const stepTitle = (asString(rec.label) ?? asString(rec.title))?.trim();
    const rawStatus = asString(rec.status)?.trim() as
      | PlanStepStatus
      | undefined;
    if (!stepTitle || seen.has(id)) continue;
    seen.add(id);
    steps.push({
      id,
      title: stepTitle,
      description:
        (asString(rec.description) ?? asString(rec.detail))?.trim() ||
        undefined,
      status:
        rawStatus && VALID_STATUSES.has(rawStatus) ? rawStatus : "pending",
      badge: asString(rec.badge)?.trim() || undefined,
    });
  }
  return steps;
}

export function parsePresentPlan(
  part: ToolCallMessagePart,
): ParseResult<PlanCardData> {
  const source = parseToolPayload(part);
  if (!source) return { success: false };

  const title = asString(source.title)?.trim();
  if (!title || !Array.isArray(source.steps)) return { success: false };

  const steps = parseSteps(source.steps);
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
      className="aui-plan-card rounded-card border-aomi-border bg-aomi-surface my-2 overflow-hidden border"
    >
      <div className="border-aomi-border bg-aomi-raised border-b px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <ListChecksIcon className="text-aomi-muted size-4 shrink-0" />
            <span className="text-aomi-fg type-row truncate font-medium">
              {data.title}
            </span>
          </div>
          <span className="text-aomi-muted type-meta shrink-0 tabular-nums">
            {completedCount} of {data.steps.length}
          </span>
        </div>
        {data.description ? (
          <p className="text-aomi-muted type-meta mt-0.5">{data.description}</p>
        ) : null}
        <div
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`${data.title} progress`}
          className="bg-aomi-surface mt-2 h-1.5 w-full overflow-hidden rounded-full"
        >
          <div
            className="bg-aomi-fg h-full rounded-full transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      <StepList steps={data.steps} />
    </div>
  );
};

export function StepList({ steps }: { steps: PlanStepItem[] }) {
  return (
    <ol className="divide-aomi-border/60 divide-y">
      {steps.map((step) => (
        <li
          key={step.id}
          data-step-status={step.status}
          className="flex items-start gap-2.5 px-3.5 py-2.5"
        >
          <span className="mt-0.5 shrink-0">
            {step.status === "completed" ? (
              <CheckCircleIcon className="text-aomi-success size-4" />
            ) : step.status === "in_progress" ? (
              <CircleNotchIcon className="text-aomi-fg size-4 animate-spin" />
            ) : step.status === "failed" ? (
              <XCircleIcon className="text-aomi-danger size-4" />
            ) : step.status === "skipped" ? (
              <MinusIcon className="text-aomi-muted size-4" />
            ) : (
              <CircleIcon className="text-aomi-muted size-4" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  "type-meta font-medium",
                  step.status === "skipped"
                    ? "text-aomi-muted line-through"
                    : "text-aomi-fg",
                )}
              >
                {step.title}
              </span>
              {step.badge ? (
                <span className="border-aomi-border bg-aomi-raised text-aomi-muted rounded-full border px-2 py-0.5 text-[10px] font-medium">
                  {step.badge}
                </span>
              ) : null}
            </div>
            {step.description ? (
              <p className="text-aomi-muted mt-0.5 text-[11px]">
                {step.description}
              </p>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
