"use client";

import { cn } from "@/lib/cn";
import { useState } from "react";
import {
  CaretRightIcon,
  CircleNotchIcon,
  FlowArrowIcon,
  PlanetIcon,
  WarningCircleIcon,
} from "@/icons/ui-icons";
import { type TaskRunState } from "@aomi-labs/react";
import { TextMessagePartProvider } from "@assistant-ui/react";
import { MarkdownText } from "@/thread/markdown-text";
import { allowanceExhausted } from "@/thread/notice-codes";
import { focusRing } from "./presentation";
import { STATES } from "@/ui/aomi/states";

export function SubagentRow({ agent }: { agent: TaskRunState }) {
  const [open, setOpen] = useState(false);
  // Child failures carry the stop code inside the message.
  const message =
    agent.status === "failed" && agent.message?.includes(allowanceExhausted)
      ? "This task stopped when the request reached its allowance."
      : // The preview may end inside a reference.
        agent.message?.replace(/\{\{[^{}]*$/, "…");
  const hasMessage = Boolean(message?.trim());
  const workflow = agent.toolName === "run_workflow";
  const Icon = workflow ? FlowArrowIcon : PlanetIcon;
  const label =
    agent.label || (workflow ? "Run workflow" : agent.agent || "Subagent");
  const status =
    agent.status === "completed"
      ? STATES.done.label
      : agent.status === "running"
        ? STATES.working.label
        : agent.status === "failed"
          ? STATES.failed.label
          : agent.status === "cancelled"
            ? "Cancelled"
            : "Stalled";

  return (
    <section className="py-2" aria-label={label}>
      <button
        type="button"
        aria-expanded={hasMessage ? open : undefined}
        aria-controls={hasMessage ? `subagent-${agent.agentId}` : undefined}
        onClick={() => hasMessage && setOpen((current) => !current)}
        className={cn(
          focusRing,
          "group/agent rounded-control flex w-full items-center gap-2.5 text-left",
          hasMessage ? "cursor-pointer" : "cursor-default",
        )}
      >
        <Icon aria-hidden="true" className="text-aomi-muted size-4 shrink-0" />
        <span
          className="type-control min-w-0 truncate font-medium"
          title={label}
        >
          {label}
        </span>
        <span className="flex min-w-3 flex-1">
          {hasMessage && (
            <CaretRightIcon
              aria-hidden="true"
              className={cn(
                "text-aomi-muted-soft duration-slow size-3 transition-[rotate,opacity] motion-reduce:transition-none",
                open
                  ? "rotate-90 opacity-100"
                  : "opacity-0 group-hover/agent:opacity-100 group-focus-visible/agent:opacity-100 pointer-coarse:opacity-100",
              )}
            />
          )}
        </span>
        <SubagentStatus status={agent.status} label={status} />
      </button>
      {hasMessage && (
        <div
          id={`subagent-${agent.agentId}`}
          aria-hidden={!open}
          inert={!open}
          data-subagent-content={agent.agentId}
          className={cn(
            "duration-base ease-aomi grid transition-[grid-template-rows,opacity] motion-reduce:transition-none",
            open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
          )}
        >
          <div className="relative min-h-0 overflow-hidden">
            <div className="text-aomi-muted type-meta [&_.aui-md]:type-meta overflow-hidden pt-2 pl-[26px] leading-5 break-words [&_.aui-md]:leading-5 [&_.aui-md>*:first-child]:mt-0 [&_.aui-md>*:last-child]:mb-0">
              <TextMessagePartProvider text={message!} isRunning={false}>
                <MarkdownText reply="labels" />
              </TextMessagePartProvider>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function SubagentStatus({
  status,
  label,
}: {
  status: TaskRunState["status"];
  label: string;
}) {
  return (
    <span
      role="status"
      aria-label={label}
      title={label}
      className={cn(
        "grid size-5 shrink-0 place-items-center",
        status === "failed" ? "text-aomi-danger" : "text-aomi-muted",
      )}
    >
      {/* A finished agent needs no mark, as in the working trace. */}
      {status === "completed" ? null : status === "running" ? (
        <CircleNotchIcon
          aria-hidden="true"
          className="size-4 animate-spin motion-reduce:animate-none"
        />
      ) : (
        <WarningCircleIcon aria-hidden="true" className="size-4" />
      )}
    </span>
  );
}
