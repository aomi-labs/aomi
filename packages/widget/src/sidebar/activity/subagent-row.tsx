"use client";

import { cn } from "@/lib/cn";
import { useState } from "react";
import {
  CheckIcon,
  CircleNotchIcon,
  FlowArrowIcon,
  RobotIcon,
  WarningCircleIcon,
} from "@/icons/ui-icons";
import { type TaskRunState } from "@aomi-labs/react";
import { TextMessagePartProvider } from "@assistant-ui/react";
import { MarkdownText } from "@/thread/markdown-text";
import { allowanceExhausted } from "@/thread/notice-codes";
import { focusRing } from "./presentation";

export function SubagentRow({
  agent,
  index,
}: {
  agent: TaskRunState;
  index: number;
}) {
  const [open, setOpen] = useState(false);
  // Child failures carry the stop code inside the message.
  const message =
    agent.status === "failed" && agent.message?.includes(allowanceExhausted)
      ? "This task stopped when the request reached its allowance."
      : agent.message;
  const hasMessage = Boolean(message?.trim());
  const workflow = agent.toolName === "run_workflow";
  const Icon = workflow ? FlowArrowIcon : RobotIcon;
  const label =
    agent.label || (workflow ? "Run workflow" : agent.agent || "Subagent");
  const status =
    agent.status === "completed"
      ? "Completed"
      : agent.status === "running"
        ? "Working"
        : agent.status === "failed"
          ? "Failed"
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
          "rounded-control flex w-full items-center gap-2.5 text-left",
          hasMessage ? "cursor-pointer" : "cursor-default",
        )}
      >
        <Icon
          aria-hidden="true"
          className={cn(
            "size-4 shrink-0",
            !workflow && index % 2 ? "text-pink-500" : "text-aomi-accent",
          )}
        />
        <span className="type-meta min-w-0 flex-1 truncate" title={label}>
          {label}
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
            <div className="text-aomi-muted type-meta [&_.aui-md]:type-meta overflow-hidden break-words pl-[26px] pt-2 leading-5 [&_.aui-md>*:first-child]:mt-0 [&_.aui-md>*:last-child]:mb-0 [&_.aui-md]:leading-5">
              <TextMessagePartProvider text={message!} isRunning={false}>
                <MarkdownText />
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
        status === "completed"
          ? "text-aomi-success"
          : status === "failed"
            ? "text-aomi-danger"
            : status === "running"
              ? "text-aomi-accent"
              : "text-aomi-muted",
      )}
    >
      {status === "completed" ? (
        <CheckIcon aria-hidden="true" className="size-4" />
      ) : status === "running" ? (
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
