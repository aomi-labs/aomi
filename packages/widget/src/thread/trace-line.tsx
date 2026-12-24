"use client";

import { useRef, type FC } from "react";
import type { DisplayChip } from "@aomi-labs/client";
import { CaretRightIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { ToolChipView } from "./tool-chip";
import { useTraceAttribution } from "./trace-attribution";
import { traceIcon } from "./trace-icons";
import { Swap, useFlip } from "./trace-motion";
import { usePillFit } from "./use-pill-fit";

/** Shared disclosure line for grouped steps and individual delegated runs. */
export const TraceLine: FC<{
  lineId: string;
  icon: string;
  heading: string;
  chips: readonly DisplayChip[];
  failed: boolean;
  open: boolean;
  onToggle: () => void;
  animate: boolean;
  count?: number;
  expandable?: boolean;
  agent?: { label: string; status: string; running: boolean };
}> = ({
  lineId,
  icon,
  heading,
  chips,
  failed,
  open,
  onToggle,
  animate,
  count = 0,
  expandable = true,
  agent,
}) => {
  const { packages } = useTraceAttribution();
  const Icon = traceIcon(icon, packages);
  const firstKey = useRef(lineId);
  const flip = useFlip<HTMLButtonElement>();
  const fit = usePillFit(flip, lineId, heading, chips, icon);
  return (
    <button
      ref={flip}
      type="button"
      disabled={!expandable}
      aria-expanded={expandable ? open : undefined}
      title={agent?.label}
      onClick={onToggle}
      className={cn(
        agent && "aui-working-agent-header",
        "group/line focus-visible:outline-aomi-ring rounded-control type-row relative flex min-h-7 w-fit max-w-full items-center gap-x-2.5 text-left font-normal outline-offset-[3px] focus-visible:outline-2",
      )}
    >
      {agent && <span className="sr-only">{agent.status}</span>}
      <span className="text-aomi-muted group-hover/line:text-aomi-fg flex w-4 shrink-0 justify-center transition-colors">
        <Swap id={lineId}>
          <span className="flex size-4 items-center justify-center">
            <Icon
              className={cn(
                "block size-4 shrink-0",
                agent && "aui-working-agent-bot",
              )}
            />
          </span>
        </Swap>
      </span>
      <Swap id={lineId}>
        <span
          ref={fit.title}
          data-testid="trace-burst-title"
          className={cn(
            "text-aomi-fg block min-w-0 truncate whitespace-nowrap",
            agent && "aui-working-agent-label",
            agent?.running && "aui-working-shimmer",
          )}
        >
          {heading}
        </span>
      </Swap>
      {chips.length > 0 && (
        <span
          key={lineId}
          ref={fit.pills}
          data-testid="trace-burst-chips"
          className={cn(
            // The button stays the pointer target when a logo redraws.
            "flex shrink-0 items-center gap-1.5 [&_svg]:pointer-events-none",
            (icon === "glyph:package" || failed) &&
              "max-w-[50%] [&>*]:shrink-0",
          )}
        >
          {chips.map((chip, index) => (
            <ToolChipView
              key={index}
              chip={chip}
              index={index}
              inControl
              animate={animate && lineId !== firstKey.current}
            />
          ))}
        </span>
      )}
      {count > 1 && (
        <span
          data-flip="count"
          className="text-aomi-muted type-meta shrink-0 whitespace-nowrap tabular-nums"
        >
          {count} steps
        </span>
      )}
      {expandable && (
        <span data-flip="arrow" className="shrink-0">
          <CaretRightIcon
            className={cn(
              "text-aomi-muted group-hover/line:text-aomi-fg duration-slow size-3 opacity-75 transition-[rotate,opacity,color] group-hover/line:opacity-100",
              open && "rotate-90",
            )}
          />
        </span>
      )}
    </button>
  );
};
